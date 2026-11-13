import asyncio
import hashlib
import hmac
import io
import logging
import os
import re
import secrets
import uuid
from contextlib import suppress
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Annotated, Optional

import bcrypt
import jwt
import requests
from bson import ObjectId
from bson.errors import InvalidId
from dotenv import load_dotenv
from fastapi import APIRouter, Depends, FastAPI, File, HTTPException, Response, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import StreamingResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from motor.motor_asyncio import AsyncIOMotorClient
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font
from pydantic import BaseModel, Field
from pymongo import ASCENDING, DESCENDING, IndexModel
from pymongo.errors import DuplicateKeyError
from starlette.middleware.cors import CORSMiddleware

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")

MONGO_URL = os.environ["MONGO_URL"]
DB_NAME = os.environ["DB_NAME"]
JWT_SECRET = os.environ["JWT_SECRET"]
JWT_ISSUER = os.environ.get("JWT_ISSUER", "sunshine-api")
ALGORITHM = "HS256"
TOKEN_MINUTES = 60 * 24 * 7  # 7 days

# Optional: set this in the hosting environment to replace the password of the old "admin" account.
ADMIN_PASSWORD = os.environ.get("ADMIN_PASSWORD", "")
DEFAULT_ADMIN_PASSWORD = "sunshine123"

# Email (Brevo HTTP API). Render free instances cannot use SMTP ports, so we send over HTTPS.
BREVO_API_KEY = os.environ.get("BREVO_API_KEY", "")
MAIL_FROM_EMAIL = os.environ.get("MAIL_FROM_EMAIL", "")
MAIL_FROM_NAME = os.environ.get("MAIL_FROM_NAME", "Sunshine Developers")
MAIL_CODE_MINUTES = 10
MAIL_COOLDOWN_SECONDS = 60
MAIL_MAX_ATTEMPTS = 5
MAIL_DAILY_LIMIT = 10  # emails per account per day

EMERGENT_KEY = os.environ.get("EMERGENT_LLM_KEY", "")
STORAGE_BASE = (os.environ.get("INTEGRATION_PROXY_URL") or "").strip() or "https://integrations.emergentagent.com"
STORAGE_URL = STORAGE_BASE.rstrip("/") + "/objstore/api/v1/storage"
APP_NAME = "sunshine-developers"
storage_key: Optional[str] = None

client = AsyncIOMotorClient(MONGO_URL)
db = client[DB_NAME]

INDEXES: dict[str, list[IndexModel]] = {
    "owners": [
        IndexModel([("username", ASCENDING)], name="username", unique=True),
        IndexModel(
            [("email", ASCENDING)],
            name="email_unique",
            unique=True,
            partialFilterExpression={"email": {"$type": "string"}},
        ),
        IndexModel(
            [("mobile", ASCENDING)],
            name="mobile_unique",
            unique=True,
            partialFilterExpression={"mobile": {"$type": "string"}},
        ),
    ],
    "workers": [
        IndexModel([("id", ASCENDING)], name="id", unique=True),
        IndexModel([("owner_id", ASCENDING), ("created_at", DESCENDING)], name="owner_created_desc"),
    ],
    "attendance": [
        IndexModel([("worker_id", ASCENDING), ("date", ASCENDING)], name="worker_date", unique=True),
        IndexModel([("owner_id", ASCENDING), ("date", ASCENDING)], name="owner_date"),
    ],
    "auth_codes": [
        IndexModel([("owner_id", ASCENDING), ("purpose", ASCENDING)], name="owner_purpose", unique=True),
        IndexModel([("expires_at", ASCENDING)], name="expires_ttl", expireAfterSeconds=0),
    ],
    "statements": [
        IndexModel([("ref", ASCENDING)], name="ref", unique=True),
        IndexModel([("owner_id", ASCENDING), ("created_at", DESCENDING)], name="owner_created_desc"),
    ],
}


async def ensure_indexes() -> None:
    for collection, models in INDEXES.items():
        for model in models:
            try:
                await db[collection].create_indexes([model])
            except Exception as exc:
                logging.getLogger(__name__).error("ensure_indexes(%s.%s): %s", collection, model.document["name"], exc)


# ---------- Storage helpers ----------
def _init_storage_sync() -> str:
    global storage_key
    if storage_key:
        return storage_key
    if not EMERGENT_KEY:
        raise HTTPException(500, "Object storage is not configured")
    resp = requests.post(f"{STORAGE_URL}/init", json={"emergent_key": EMERGENT_KEY}, timeout=30)
    resp.raise_for_status()
    storage_key = resp.json()["storage_key"]
    return storage_key


def _put_object_sync(path: str, data: bytes, content_type: str) -> dict:
    global storage_key
    key = _init_storage_sync()
    resp = requests.put(
        f"{STORAGE_URL}/objects/{path}",
        headers={"X-Storage-Key": key, "Content-Type": content_type},
        data=data,
        timeout=120,
    )
    if resp.status_code == 503:
        storage_key = None
        key = _init_storage_sync()
        resp = requests.put(
            f"{STORAGE_URL}/objects/{path}",
            headers={"X-Storage-Key": key, "Content-Type": content_type},
            data=data,
            timeout=120,
        )
    resp.raise_for_status()
    return resp.json()


def _get_object_sync(path: str) -> tuple[bytes, str]:
    global storage_key
    key = _init_storage_sync()
    resp = requests.get(f"{STORAGE_URL}/objects/{path}", headers={"X-Storage-Key": key}, timeout=60)
    if resp.status_code == 503:
        storage_key = None
        key = _init_storage_sync()
        resp = requests.get(f"{STORAGE_URL}/objects/{path}", headers={"X-Storage-Key": key}, timeout=60)
    resp.raise_for_status()
    return resp.content, resp.headers.get("Content-Type", "application/octet-stream")


# ---------- Auth helpers ----------
def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("ascii")


def verify_password(password: str, stored: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode("utf-8"), stored.encode("ascii"))
    except (ValueError, TypeError):
        return False


def issue_token(owner: dict) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "sub": str(owner["_id"]),
        "ver": owner.get("token_version", 1),
        "iss": JWT_ISSUER,
        "iat": now,
        "exp": now + timedelta(minutes=TOKEN_MINUTES),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=ALGORITHM)


bearer = HTTPBearer(auto_error=False)


def unauthorized():
    return HTTPException(status_code=401, detail="Invalid or expired credentials", headers={"WWW-Authenticate": "Bearer"})


async def current_owner(credentials: Annotated[Optional[HTTPAuthorizationCredentials], Depends(bearer)]):
    if not credentials or credentials.scheme.lower() != "bearer":
        raise unauthorized()
    try:
        payload = jwt.decode(
            credentials.credentials,
            JWT_SECRET,
            algorithms=[ALGORITHM],
            issuer=JWT_ISSUER,
            options={"require": ["sub", "ver", "exp", "iss"]},
        )
        owner = await db.owners.find_one({"_id": ObjectId(payload["sub"])})
    except (jwt.InvalidTokenError, InvalidId, ValueError, TypeError):
        raise unauthorized()
    if not owner or owner.get("token_version", 1) != payload["ver"]:
        raise unauthorized()
    return owner


def _oid(owner: dict) -> str:
    """The id that marks which account owns a worker, attendance entry or statement."""
    return str(owner["_id"])


def _is_verified(owner: dict) -> bool:
    """Accounts without an email (the old admin account) count as verified."""
    return bool(owner.get("email_verified")) or not owner.get("email")


async def verified_owner(owner: Annotated[dict, Depends(current_owner)]):
    if not _is_verified(owner):
        raise HTTPException(403, "Please verify your email first")
    return owner


# ---------- Validation helpers ----------
USERNAME_RE = re.compile(r"^[a-z0-9_]{3,30}$")
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
MOBILE_RE = re.compile(r"^\d{10}$")


def _valid_date(value: str) -> bool:
    try:
        datetime.strptime(value, "%Y-%m-%d")
        return True
    except (ValueError, TypeError):
        return False


def _check_range(from_date: str, to_date: str) -> None:
    if not (_valid_date(from_date) and _valid_date(to_date)):
        raise HTTPException(400, "Dates must be in YYYY-MM-DD format")
    if from_date > to_date:
        raise HTTPException(400, "From date must not be after To date")


def _zero_counts() -> dict:
    return {"P": 0, "A": 0, "H": 0, "O": 0}


# ---------- Email codes (verify email / reset password) ----------
def _code_hash(owner_id: str, purpose: str, code: str) -> str:
    msg = f"{purpose}:{owner_id}:{code}".encode("utf-8")
    return hmac.new(JWT_SECRET.encode("utf-8"), msg, hashlib.sha256).hexdigest()


def _send_email_sync(to_email: str, subject: str, html: str, text: str) -> None:
    if not BREVO_API_KEY or not MAIL_FROM_EMAIL:
        raise RuntimeError("Email sending is not configured (set BREVO_API_KEY and MAIL_FROM_EMAIL)")
    resp = requests.post(
        "https://api.brevo.com/v3/smtp/email",
        headers={"api-key": BREVO_API_KEY, "accept": "application/json", "content-type": "application/json"},
        json={
            "sender": {"name": MAIL_FROM_NAME, "email": MAIL_FROM_EMAIL},
            "to": [{"email": to_email}],
            "subject": subject,
            "htmlContent": html,
            "textContent": text,
        },
        timeout=20,
    )
    if resp.status_code >= 400:
        raise RuntimeError(f"Brevo error {resp.status_code}: {resp.text[:200]}")


def _as_utc(value: datetime) -> datetime:
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


async def _mail_allowed(owner: dict) -> bool:
    """At most MAIL_DAILY_LIMIT emails per account per day."""
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    doc = await db.owners.find_one({"_id": owner["_id"]}, {"mail_day": 1, "mail_count": 1}) or {}
    if doc.get("mail_day") == today:
        if doc.get("mail_count", 0) >= MAIL_DAILY_LIMIT:
            return False
        await db.owners.update_one({"_id": owner["_id"]}, {"$inc": {"mail_count": 1}})
    else:
        await db.owners.update_one({"_id": owner["_id"]}, {"$set": {"mail_day": today, "mail_count": 1}})
    return True


async def _cooldown_left(owner_id: str, purpose: str) -> int:
    doc = await db.auth_codes.find_one({"owner_id": owner_id, "purpose": purpose}, {"created_at": 1})
    if not doc:
        return 0
    age = (datetime.now(timezone.utc) - _as_utc(doc["created_at"])).total_seconds()
    return max(MAIL_COOLDOWN_SECONDS - int(age), 0)


async def _send_code(owner: dict, purpose: str, raise_on_error: bool) -> None:
    """Creates a fresh 6-digit code (replacing any older one) and emails it."""
    if not await _mail_allowed(owner):
        if raise_on_error:
            raise HTTPException(429, "Too many emails today. Please try again tomorrow.")
        return
    code = f"{secrets.randbelow(1_000_000):06d}"
    now = datetime.now(timezone.utc)
    await db.auth_codes.replace_one(
        {"owner_id": _oid(owner), "purpose": purpose},
        {
            "owner_id": _oid(owner),
            "purpose": purpose,
            "code_hash": _code_hash(_oid(owner), purpose, code),
            "attempts": 0,
            "created_at": now,
            "expires_at": now + timedelta(minutes=MAIL_CODE_MINUTES),
        },
        upsert=True,
    )
    if purpose == "verify":
        subject = "Your Sunshine Developers verification code"
        intro = "Use this code to verify your email address."
    else:
        subject = "Your Sunshine Developers password reset code"
        intro = "Use this code to reset your password."
    text = (
        f"{intro}\n\nYour code: {code}\nIt expires in {MAIL_CODE_MINUTES} minutes.\n"
        "If you did not ask for this, you can ignore this email."
    )
    html = (
        f"<p>{intro}</p>"
        f'<p style="font-size:28px;font-weight:bold;letter-spacing:6px">{code}</p>'
        f"<p>It expires in {MAIL_CODE_MINUTES} minutes. If you did not ask for this, you can ignore this email.</p>"
    )
    try:
        await run_in_threadpool(_send_email_sync, owner["email"], subject, html, text)
    except Exception as exc:
        logging.getLogger(__name__).error("Sending %s email failed: %s", purpose, exc)
        if raise_on_error:
            raise HTTPException(502, "Could not send the email right now. Please try again later.")


async def _check_code(owner: dict, purpose: str, code: str) -> None:
    """Raises 400 unless the code is right, not expired and attempts remain. The code is single-use."""
    oid = _oid(owner)
    bad = HTTPException(400, "Invalid or expired code")
    doc = await db.auth_codes.find_one_and_update(
        {"owner_id": oid, "purpose": purpose}, {"$inc": {"attempts": 1}}, return_document=True
    )
    if not doc:
        raise bad
    if _as_utc(doc["expires_at"]) < datetime.now(timezone.utc) or doc["attempts"] > MAIL_MAX_ATTEMPTS:
        raise bad
    if not hmac.compare_digest(doc["code_hash"], _code_hash(oid, purpose, (code or "").strip())):
        raise bad
    await db.auth_codes.delete_one({"_id": doc["_id"]})


# ---------- Models ----------
class LoginBody(BaseModel):
    username: str
    password: str


class SignupBody(BaseModel):
    username: str
    email: str
    mobile: str
    password: str


class ChangeCredBody(BaseModel):
    new_username: str
    new_password: str


class CodeBody(BaseModel):
    code: str


class EmailBody(BaseModel):
    email: str


class ResetBody(BaseModel):
    email: str
    code: str
    new_password: str


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in: int
    email_verified: bool = True


class WorkerCreate(BaseModel):
    name: str
    mobile: str = Field(min_length=10, max_length=10)
    photo_url: Optional[str] = None
    daily_wage: float = 0
    half_rate: float = 0
    overtime_rate: float = 0
    upad: float = 0  # advance already paid to the worker; subtracted from the total
    notes: Optional[str] = ""


class AttendanceSet(BaseModel):
    worker_id: str
    date: str  # YYYY-MM-DD
    status: str  # P / A / H / O


class StatementCreate(BaseModel):
    worker_id: str
    from_date: str
    to_date: str


# ---------- App ----------
app = FastAPI()


@app.get("/health", include_in_schema=False)
@app.head("/health", include_in_schema=False)
async def health():
    return {"status": "ok"}


api_router = APIRouter(prefix="/api")


# ----- Auth routes -----
@api_router.post("/auth/signup", response_model=TokenResponse)
async def signup(body: SignupBody):
    username = body.username.strip().lower()
    email = body.email.strip().lower()
    mobile = body.mobile.strip()
    if not USERNAME_RE.match(username):
        raise HTTPException(400, "Username must be 3-30 characters: letters, numbers or underscore")
    if not EMAIL_RE.match(email):
        raise HTTPException(400, "Enter a valid email address")
    if not MOBILE_RE.match(mobile):
        raise HTTPException(400, "Enter a 10-digit mobile number")
    if len(body.password) < 8:
        raise HTTPException(400, "Password must be at least 8 characters")
    if await db.owners.find_one({"username": username}, {"_id": 1}):
        raise HTTPException(409, "This username is already taken")
    if await db.owners.find_one({"email": email}, {"_id": 1}):
        raise HTTPException(409, "This email is already registered")
    if await db.owners.find_one({"mobile": mobile}, {"_id": 1}):
        raise HTTPException(409, "This mobile number is already registered")
    doc = {
        "username": username,
        "email": email,
        "mobile": mobile,
        "email_verified": False,
        "mobile_verified": False,
        "password_hash": await run_in_threadpool(hash_password, body.password),
        "token_version": 1,
        "created_at": datetime.now(timezone.utc),
    }
    try:
        res = await db.owners.insert_one(doc)
    except DuplicateKeyError:
        raise HTTPException(409, "Username, email or mobile number is already registered")
    doc["_id"] = res.inserted_id
    await _send_code(doc, "verify", raise_on_error=False)  # if this fails, the app offers "Resend code"
    return TokenResponse(access_token=issue_token(doc), expires_in=TOKEN_MINUTES * 60, email_verified=False)


@api_router.post("/auth/login", response_model=TokenResponse)
async def login(body: LoginBody):
    username = body.username.strip().lower()
    owner = await db.owners.find_one({"username": username})
    if not owner or not await run_in_threadpool(verify_password, body.password, owner["password_hash"]):
        raise HTTPException(401, "Invalid username or password")
    return TokenResponse(
        access_token=issue_token(owner), expires_in=TOKEN_MINUTES * 60, email_verified=_is_verified(owner)
    )


@api_router.get("/auth/me")
async def me(owner: Annotated[dict, Depends(current_owner)]):
    return {
        "username": owner["username"],
        "email": owner.get("email"),
        "mobile": owner.get("mobile"),
        "email_verified": _is_verified(owner),
        "mobile_verified": owner.get("mobile_verified", False),
    }


@api_router.patch("/auth/credentials", response_model=TokenResponse)
async def change_credentials(body: ChangeCredBody, owner: Annotated[dict, Depends(current_owner)]):
    new_username = body.new_username.strip().lower()
    if not USERNAME_RE.match(new_username):
        raise HTTPException(400, "Username must be 3-30 characters: letters, numbers or underscore")
    if len(body.new_password) < 8:
        raise HTTPException(400, "Password must be at least 8 characters")
    new_hash = await run_in_threadpool(hash_password, body.new_password)
    try:
        updated = await db.owners.find_one_and_update(
            {"_id": owner["_id"], "token_version": owner.get("token_version", 1)},
            {
                "$set": {"username": new_username, "password_hash": new_hash},
                "$inc": {"token_version": 1},
            },
            return_document=True,
        )
    except DuplicateKeyError:
        raise HTTPException(409, "This username is already taken")
    if not updated:
        raise HTTPException(409, "Credentials changed; log in again")
    return TokenResponse(access_token=issue_token(updated), expires_in=TOKEN_MINUTES * 60)


@api_router.post("/auth/verify-email")
async def verify_email(body: CodeBody, owner: Annotated[dict, Depends(current_owner)]):
    if _is_verified(owner):
        return {"ok": True}
    await _check_code(owner, "verify", body.code)
    await db.owners.update_one({"_id": owner["_id"]}, {"$set": {"email_verified": True}})
    return {"ok": True}


@api_router.post("/auth/resend-verification")
async def resend_verification(owner: Annotated[dict, Depends(current_owner)]):
    if _is_verified(owner):
        return {"ok": True}
    wait = await _cooldown_left(_oid(owner), "verify")
    if wait > 0:
        raise HTTPException(429, f"Please wait {wait} seconds before asking for another code")
    await _send_code(owner, "verify", raise_on_error=True)
    return {"ok": True}


@api_router.post("/auth/forgot-password")
async def forgot_password(body: EmailBody):
    """Always answers the same way, so nobody can use it to find out which emails are registered."""
    email = body.email.strip().lower()
    owner = await db.owners.find_one({"email": email, "email_verified": True}) if EMAIL_RE.match(email) else None
    if owner and await _cooldown_left(_oid(owner), "reset") == 0:
        await _send_code(owner, "reset", raise_on_error=False)
    return {"ok": True, "message": "If this email belongs to a verified account, a code has been sent."}


@api_router.post("/auth/reset-password")
async def reset_password(body: ResetBody):
    if len(body.new_password) < 8:
        raise HTTPException(400, "Password must be at least 8 characters")
    owner = await db.owners.find_one({"email": body.email.strip().lower(), "email_verified": True})
    if not owner:
        raise HTTPException(400, "Invalid or expired code")
    await _check_code(owner, "reset", body.code)
    new_hash = await run_in_threadpool(hash_password, body.new_password)
    # Raising token_version also signs the account out on every other phone.
    await db.owners.update_one(
        {"_id": owner["_id"]}, {"$set": {"password_hash": new_hash}, "$inc": {"token_version": 1}}
    )
    return {"ok": True}


# ----- Worker routes -----
def _worker_out(doc: dict) -> dict:
    return {
        "id": doc["id"],
        "name": doc["name"],
        "mobile": doc["mobile"],
        "photo_url": doc.get("photo_url"),
        "daily_wage": doc.get("daily_wage", 0),
        "half_rate": doc.get("half_rate", 0),
        "overtime_rate": doc.get("overtime_rate", 0),
        "upad": doc.get("upad", 0),
        "notes": doc.get("notes", ""),
        "created_at": doc.get("created_at").isoformat() if doc.get("created_at") else None,
    }


@api_router.get("/workers")
async def list_workers(owner: Annotated[dict, Depends(verified_owner)]):
    cursor = db.workers.find({"owner_id": _oid(owner)}, {"_id": 0}).sort("created_at", DESCENDING)
    return [_worker_out(d) async for d in cursor]


@api_router.post("/workers")
async def create_worker(body: WorkerCreate, owner: Annotated[dict, Depends(verified_owner)]):
    doc = body.dict()
    doc["id"] = str(uuid.uuid4())
    doc["owner_id"] = _oid(owner)
    doc["created_at"] = datetime.now(timezone.utc)
    await db.workers.insert_one(doc)
    doc.pop("_id", None)
    return _worker_out(doc)


@api_router.get("/workers/{worker_id}")
async def get_worker(worker_id: str, owner: Annotated[dict, Depends(verified_owner)]):
    doc = await db.workers.find_one({"id": worker_id, "owner_id": _oid(owner)}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Worker not found")
    return _worker_out(doc)


@api_router.put("/workers/{worker_id}")
async def update_worker(worker_id: str, body: WorkerCreate, owner: Annotated[dict, Depends(verified_owner)]):
    update = body.dict(exclude_unset=True)
    res = await db.workers.find_one_and_update(
        {"id": worker_id, "owner_id": _oid(owner)},
        {"$set": update},
        projection={"_id": 0},
        return_document=True,
    )
    if not res:
        raise HTTPException(404, "Worker not found")
    return _worker_out(res)


@api_router.delete("/workers/{worker_id}")
async def delete_worker(worker_id: str, owner: Annotated[dict, Depends(verified_owner)]):
    oid = _oid(owner)
    res = await db.workers.delete_one({"id": worker_id, "owner_id": oid})
    if res.deleted_count == 0:
        raise HTTPException(404, "Worker not found")
    await db.attendance.delete_many({"worker_id": worker_id, "owner_id": oid})
    return {"ok": True}


# ----- Photo upload -----
@api_router.post("/upload")
async def upload_photo(file: UploadFile = File(...), _: Annotated[dict, Depends(verified_owner)] = None):
    contents = await file.read()
    if not contents:
        raise HTTPException(400, "Empty file")
    ext = (file.filename or "upload.jpg").split(".")[-1].lower()
    if ext not in {"jpg", "jpeg", "png", "webp", "heic"}:
        ext = "jpg"
    path = f"{APP_NAME}/uploads/photos/{uuid.uuid4()}.{ext}"
    content_type = file.content_type or f"image/{ext}"
    try:
        result = await run_in_threadpool(_put_object_sync, path, contents, content_type)
    except requests.HTTPError as e:
        raise HTTPException(502, f"Storage upload failed: {e}")
    # Public URL via our backend serve route
    serve_url = f"/api/files/{result['path']}"
    return {"path": result["path"], "url": serve_url}


@api_router.get("/files/{path:path}")
async def serve_file(path: str):
    try:
        content, ctype = await run_in_threadpool(_get_object_sync, path)
    except requests.HTTPError:
        raise HTTPException(404, "File not found")
    return Response(content=content, media_type=ctype)


# ----- Attendance -----
@api_router.get("/attendance")
async def get_attendance(date: str, owner: Annotated[dict, Depends(verified_owner)]):
    cursor = db.attendance.find({"owner_id": _oid(owner), "date": date}, {"_id": 0, "owner_id": 0})
    return [d async for d in cursor]


@api_router.post("/attendance")
async def set_attendance(body: AttendanceSet, owner: Annotated[dict, Depends(verified_owner)]):
    if body.status not in {"P", "A", "H", "O"}:
        raise HTTPException(400, "Invalid status")
    if not _valid_date(body.date):
        raise HTTPException(400, "Date must be in YYYY-MM-DD format")
    oid = _oid(owner)
    if not await db.workers.find_one({"id": body.worker_id, "owner_id": oid}, {"_id": 1}):
        raise HTTPException(404, "Worker not found")
    await db.attendance.update_one(
        {"worker_id": body.worker_id, "date": body.date},
        {"$set": {"status": body.status, "owner_id": oid, "updated_at": datetime.now(timezone.utc)}},
        upsert=True,
    )
    return {"ok": True}


@api_router.get("/attendance/summary")
async def attendance_summary(date: str, owner: Annotated[dict, Depends(verified_owner)]):
    counts = _zero_counts()
    async for d in db.attendance.find({"owner_id": _oid(owner), "date": date}, {"_id": 0, "status": 1}):
        counts[d["status"]] = counts.get(d["status"], 0) + 1
    return counts


# ----- Wage calculation (same rules for the PDF statement and the Excel export) -----
async def _attendance_counts(owner_id: str, from_date: str, to_date: str, worker_id: Optional[str] = None) -> dict:
    """Returns {worker_id: {"P": n, "A": n, "H": n, "O": n}} for the period."""
    match: dict = {"owner_id": owner_id, "date": {"$gte": from_date, "$lte": to_date}}
    if worker_id:
        match["worker_id"] = worker_id
    pipeline = [
        {"$match": match},
        {"$group": {"_id": {"w": "$worker_id", "s": "$status"}, "n": {"$sum": 1}}},
    ]
    result: dict[str, dict] = {}
    async for row in db.attendance.aggregate(pipeline):
        counts = result.setdefault(row["_id"]["w"], _zero_counts())
        key = row["_id"]["s"]
        counts[key] = counts.get(key, 0) + row["n"]
    return result


def _amounts(worker: dict, counts: dict) -> dict:
    """Total = present days x daily wage + half days x half rate + overtime x overtime rate - upad."""
    daily = float(worker.get("daily_wage", 0) or 0)
    half = float(worker.get("half_rate", 0) or 0)
    ot = float(worker.get("overtime_rate", 0) or 0)
    upad = float(worker.get("upad", 0) or 0)
    amt_present = counts["P"] * daily
    amt_half = counts["H"] * half
    amt_ot = counts["O"] * ot
    gross = amt_present + amt_half + amt_ot
    return {
        "daily_wage": daily,
        "half_rate": half,
        "overtime_rate": ot,
        "amt_present": round(amt_present, 2),
        "amt_half": round(amt_half, 2),
        "amt_overtime": round(amt_ot, 2),
        "gross": round(gross, 2),
        "upad": round(upad, 2),
        "total": round(gross - upad, 2),
    }


# ----- Statements -----
async def _next_ref(date_str: str) -> str:
    prefix = f"SD-{date_str}-"
    last = await db.statements.find({"ref": {"$regex": f"^{prefix}"}}).sort("ref", -1).limit(1).to_list(1)
    seq = 1
    if last:
        try:
            seq = int(last[0]["ref"].split("-")[-1]) + 1
        except Exception:
            seq = 1
    return f"{prefix}{seq:03d}"


def _diff_period(from_str: str, to_str: str) -> dict:
    d1 = datetime.strptime(from_str, "%Y-%m-%d").date()
    d2 = datetime.strptime(to_str, "%Y-%m-%d").date()
    total_days = (d2 - d1).days + 1
    y = d2.year - d1.year
    m = d2.month - d1.month
    dd = d2.day - d1.day
    if dd < 0:
        m -= 1
        dd += 30  # approximate
    if m < 0:
        y -= 1
        m += 12
    return {"total_days": max(total_days, 0), "years": y, "months": m, "days": dd}


@api_router.post("/statements")
async def create_statement(body: StatementCreate, owner: Annotated[dict, Depends(verified_owner)]):
    _check_range(body.from_date, body.to_date)
    oid = _oid(owner)
    worker = await db.workers.find_one({"id": body.worker_id, "owner_id": oid}, {"_id": 0})
    if not worker:
        raise HTTPException(404, "Worker not found")
    by_worker = await _attendance_counts(oid, body.from_date, body.to_date, worker["id"])
    counts = by_worker.get(worker["id"], _zero_counts())
    period = _diff_period(body.from_date, body.to_date)
    money = _amounts(worker, counts)
    now = datetime.now(timezone.utc)
    ref = await _next_ref(now.strftime("%Y%m%d"))
    doc = {
        "ref": ref,
        "owner_id": oid,
        "worker_id": worker["id"],
        "worker_name": worker["name"],
        "worker_mobile": worker["mobile"],
        "from_date": body.from_date,
        "to_date": body.to_date,
        "total_days": period["total_days"],
        "period": period,
        "present": counts["P"],
        "absent": counts["A"],
        "half": counts["H"],
        "overtime": counts["O"],
        "created_at": now,
        **money,
    }
    await db.statements.insert_one(doc)
    doc.pop("_id", None)
    doc.pop("owner_id", None)
    doc["created_at"] = now.isoformat()
    return doc


@api_router.get("/statements")
async def list_statements(owner: Annotated[dict, Depends(verified_owner)]):
    cursor = (
        db.statements.find({"owner_id": _oid(owner)}, {"_id": 0, "owner_id": 0})
        .sort("created_at", DESCENDING)
        .limit(100)
    )
    out = []
    async for d in cursor:
        if isinstance(d.get("created_at"), datetime):
            d["created_at"] = d["created_at"].isoformat()
        out.append(d)
    return out


@api_router.delete("/statements/{ref}")
async def delete_statement(ref: str, owner: Annotated[dict, Depends(verified_owner)]):
    res = await db.statements.delete_one({"ref": ref, "owner_id": _oid(owner)})
    if res.deleted_count == 0:
        raise HTTPException(404, "Not found")
    return {"ok": True}


# ----- Export -----
@api_router.get("/export/json")
async def export_json(owner: Annotated[dict, Depends(verified_owner)]):
    oid = _oid(owner)
    hide = {"_id": 0, "owner_id": 0}
    workers = [w async for w in db.workers.find({"owner_id": oid}, hide)]
    attendance = [a async for a in db.attendance.find({"owner_id": oid}, hide)]
    statements = [s async for s in db.statements.find({"owner_id": oid}, hide)]
    for s in statements:
        if isinstance(s.get("created_at"), datetime):
            s["created_at"] = s["created_at"].isoformat()
    for w in workers:
        if isinstance(w.get("created_at"), datetime):
            w["created_at"] = w["created_at"].isoformat()
    for a in attendance:
        if isinstance(a.get("updated_at"), datetime):
            a["updated_at"] = a["updated_at"].isoformat()
    return {"workers": workers, "attendance": attendance, "statements": statements}


@api_router.get("/export/excel")
async def export_excel(from_date: str, to_date: str, owner: Annotated[dict, Depends(verified_owner)]):
    """One sheet: worker name, mobile and total payment for the period, with the grand total at the bottom."""
    _check_range(from_date, to_date)
    oid = _oid(owner)
    workers = [w async for w in db.workers.find({"owner_id": oid}, {"_id": 0}).sort("name", ASCENDING)]
    by_worker = await _attendance_counts(oid, from_date, to_date)

    wb = Workbook()
    ws = wb.active
    ws.title = "Wages"
    ws.append(["Sunshine Developers - Wage Summary"])
    ws.append([f"Period: {from_date} to {to_date}"])
    ws.append([])
    ws.append(["Sr No", "Worker Name", "Mobile", "Total Payment (₹)"])
    header_row = ws.max_row

    grand_total = 0.0
    for i, w in enumerate(workers, start=1):
        money = _amounts(w, by_worker.get(w["id"], _zero_counts()))
        grand_total += money["total"]
        ws.append([i, w["name"], str(w.get("mobile", "")), money["total"]])
    ws.append(["", "TOTAL", "", round(grand_total, 2)])
    last_row = ws.max_row

    ws["A1"].font = Font(bold=True, size=14)
    for cell in ws[header_row]:
        cell.font = Font(bold=True)
        cell.alignment = Alignment(horizontal="center")
    for cell in ws[last_row]:
        cell.font = Font(bold=True)
    for row in range(header_row + 1, last_row + 1):
        ws.cell(row=row, column=3).number_format = "@"
        ws.cell(row=row, column=4).number_format = "#,##0.00"
    ws.column_dimensions["A"].width = 8
    ws.column_dimensions["B"].width = 30
    ws.column_dimensions["C"].width = 16
    ws.column_dimensions["D"].width = 20

    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    return StreamingResponse(
        buf,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f"attachment; filename=sunshine_wages_{from_date}_{to_date}.xlsx"},
    )


# ----- Accounts setup (runs at startup) -----
async def prepare_accounts() -> None:
    log = logging.getLogger(__name__)
    admin = await db.owners.find_one({"username": "admin"})
    if ADMIN_PASSWORD:
        if admin is None:
            await db.owners.insert_one(
                {
                    "username": "admin",
                    "password_hash": hash_password(ADMIN_PASSWORD),
                    "token_version": 1,
                    "created_at": datetime.now(timezone.utc),
                }
            )
            log.info("Created the admin account from ADMIN_PASSWORD")
        elif not verify_password(ADMIN_PASSWORD, admin["password_hash"]):
            await db.owners.update_one(
                {"_id": admin["_id"]},
                {"$set": {"password_hash": hash_password(ADMIN_PASSWORD)}, "$inc": {"token_version": 1}},
            )
            log.info("Updated the admin password from ADMIN_PASSWORD")
        admin = await db.owners.find_one({"username": "admin"})
    if admin is None:
        return
    if verify_password(DEFAULT_ADMIN_PASSWORD, admin["password_hash"]):
        log.warning("The admin account still uses the old default password. Set ADMIN_PASSWORD to replace it.")
    # Data created before accounts existed belongs to the admin account.
    admin_id = str(admin["_id"])
    for name in ("workers", "attendance", "statements"):
        res = await db[name].update_many({"owner_id": {"$exists": False}}, {"$set": {"owner_id": admin_id}})
        if res.modified_count:
            log.info("Assigned %s existing %s records to the admin account", res.modified_count, name)


app.include_router(api_router)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

logging.basicConfig(level=logging.INFO, format="%(asctime)s - %(name)s - %(levelname)s - %(message)s")
logger = logging.getLogger(__name__)


@app.on_event("startup")
async def start_up():
    app.state.index_task = asyncio.create_task(ensure_indexes())
    try:
        await prepare_accounts()
    except Exception as e:
        logger.error("Account setup failed: %s", e)


@app.on_event("shutdown")
async def shutdown_db_client():
    app.state.index_task.cancel()
    with suppress(asyncio.CancelledError):
        await app.state.index_task
    client.close()