import asyncio
import io
import logging
import os
import uuid
from contextlib import suppress
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Annotated, List, Optional

import bcrypt
import jwt
import pandas as pd
import requests
from bson import ObjectId
from dotenv import load_dotenv
from fastapi import (APIRouter, Depends, FastAPI, File, Form, HTTPException,
                     Query, Request, Response, UploadFile, status)
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import StreamingResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from motor.motor_asyncio import AsyncIOMotorClient
from pydantic import BaseModel, Field
from pymongo import ASCENDING, DESCENDING, IndexModel
from starlette.middleware.cors import CORSMiddleware

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")

MONGO_URL = os.environ["MONGO_URL"]
DB_NAME = os.environ["DB_NAME"]
JWT_SECRET = os.environ["JWT_SECRET"]
JWT_ISSUER = os.environ.get("JWT_ISSUER", "sunshine-api")
ALGORITHM = "HS256"
TOKEN_MINUTES = 60 * 24 * 7  # 7 days

EMERGENT_KEY = os.environ.get("EMERGENT_LLM_KEY", "")
STORAGE_BASE = (os.environ.get("INTEGRATION_PROXY_URL") or "").strip() or "https://integrations.emergentagent.com"
STORAGE_URL = STORAGE_BASE.rstrip("/") + "/objstore/api/v1/storage"
APP_NAME = "sunshine-developers"
storage_key: Optional[str] = None

client = AsyncIOMotorClient(MONGO_URL)
db = client[DB_NAME]

INDEXES: dict[str, list[IndexModel]] = {
    "owners": [IndexModel([("username", ASCENDING)], name="username", unique=True)],
    "workers": [
        IndexModel([("id", ASCENDING)], name="id", unique=True),
        IndexModel([("created_at", DESCENDING)], name="created_at_desc"),
    ],
    "attendance": [
        IndexModel([("worker_id", ASCENDING), ("date", ASCENDING)], name="worker_date", unique=True),
        IndexModel([("date", ASCENDING)], name="date"),
    ],
    "statements": [
        IndexModel([("ref", ASCENDING)], name="ref", unique=True),
        IndexModel([("created_at", DESCENDING)], name="created_at_desc"),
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
    except (jwt.InvalidTokenError, ValueError, TypeError):
        raise unauthorized()
    if not owner or owner.get("token_version", 1) != payload["ver"]:
        raise unauthorized()
    return owner


# ---------- Models ----------
class LoginBody(BaseModel):
    username: str
    password: str


class ChangeCredBody(BaseModel):
    new_username: str
    new_password: str


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in: int


class WorkerCreate(BaseModel):
    name: str
    mobile: str = Field(min_length=10, max_length=10)
    photo_url: Optional[str] = None
    daily_wage: float = 0
    half_rate: float = 0
    overtime_rate: float = 0
    notes: Optional[str] = ""


class Worker(WorkerCreate):
    id: str
    created_at: datetime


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
@api_router.post("/auth/login", response_model=TokenResponse)
async def login(body: LoginBody):
    owner = await db.owners.find_one({"username": body.username})
    if not owner or not verify_password(body.password, owner["password_hash"]):
        raise HTTPException(401, "Invalid username or password")
    return TokenResponse(access_token=issue_token(owner), expires_in=TOKEN_MINUTES * 60)


@api_router.get("/auth/me")
async def me(owner: Annotated[dict, Depends(current_owner)]):
    return {"username": owner["username"]}


@api_router.patch("/auth/credentials", response_model=TokenResponse)
async def change_credentials(body: ChangeCredBody, owner: Annotated[dict, Depends(current_owner)]):
    updated = await db.owners.find_one_and_update(
        {"_id": owner["_id"], "token_version": owner.get("token_version", 1)},
        {
            "$set": {"username": body.new_username, "password_hash": hash_password(body.new_password)},
            "$inc": {"token_version": 1},
        },
        return_document=True,
    )
    if not updated:
        raise HTTPException(409, "Credentials changed; log in again")
    return TokenResponse(access_token=issue_token(updated), expires_in=TOKEN_MINUTES * 60)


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
        "notes": doc.get("notes", ""),
        "created_at": doc.get("created_at").isoformat() if doc.get("created_at") else None,
    }


@api_router.get("/workers")
async def list_workers(_: Annotated[dict, Depends(current_owner)]):
    cursor = db.workers.find({}, {"_id": 0}).sort("created_at", DESCENDING)
    return [_worker_out(d) async for d in cursor]


@api_router.post("/workers")
async def create_worker(body: WorkerCreate, _: Annotated[dict, Depends(current_owner)]):
    doc = body.dict()
    doc["id"] = str(uuid.uuid4())
    doc["created_at"] = datetime.now(timezone.utc)
    await db.workers.insert_one(doc)
    doc.pop("_id", None)
    return _worker_out(doc)


@api_router.get("/workers/{worker_id}")
async def get_worker(worker_id: str, _: Annotated[dict, Depends(current_owner)]):
    doc = await db.workers.find_one({"id": worker_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Worker not found")
    return _worker_out(doc)


@api_router.put("/workers/{worker_id}")
async def update_worker(worker_id: str, body: WorkerCreate, _: Annotated[dict, Depends(current_owner)]):
    update = body.dict()
    res = await db.workers.find_one_and_update(
        {"id": worker_id}, {"$set": update}, projection={"_id": 0}, return_document=True
    )
    if not res:
        raise HTTPException(404, "Worker not found")
    return _worker_out(res)


@api_router.delete("/workers/{worker_id}")
async def delete_worker(worker_id: str, _: Annotated[dict, Depends(current_owner)]):
    res = await db.workers.delete_one({"id": worker_id})
    if res.deleted_count == 0:
        raise HTTPException(404, "Worker not found")
    await db.attendance.delete_many({"worker_id": worker_id})
    return {"ok": True}


# ----- Photo upload -----
@api_router.post("/upload")
async def upload_photo(file: UploadFile = File(...), _: Annotated[dict, Depends(current_owner)] = None):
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
async def get_attendance(date: str, _: Annotated[dict, Depends(current_owner)]):
    cursor = db.attendance.find({"date": date}, {"_id": 0})
    return [d async for d in cursor]


@api_router.post("/attendance")
async def set_attendance(body: AttendanceSet, _: Annotated[dict, Depends(current_owner)]):
    if body.status not in {"P", "A", "H", "O"}:
        raise HTTPException(400, "Invalid status")
    await db.attendance.update_one(
        {"worker_id": body.worker_id, "date": body.date},
        {"$set": {"status": body.status, "updated_at": datetime.now(timezone.utc)}},
        upsert=True,
    )
    return {"ok": True}


@api_router.get("/attendance/summary")
async def attendance_summary(date: str, _: Annotated[dict, Depends(current_owner)]):
    counts = {"P": 0, "A": 0, "H": 0, "O": 0}
    async for d in db.attendance.find({"date": date}, {"_id": 0, "status": 1}):
        counts[d["status"]] = counts.get(d["status"], 0) + 1
    return counts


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
async def create_statement(body: StatementCreate, _: Annotated[dict, Depends(current_owner)]):
    worker = await db.workers.find_one({"id": body.worker_id}, {"_id": 0})
    if not worker:
        raise HTTPException(404, "Worker not found")
    # tally attendance in date range
    counts = {"P": 0, "A": 0, "H": 0, "O": 0}
    async for d in db.attendance.find(
        {"worker_id": body.worker_id, "date": {"$gte": body.from_date, "$lte": body.to_date}},
        {"_id": 0, "status": 1},
    ):
        counts[d["status"]] = counts.get(d["status"], 0) + 1
    period = _diff_period(body.from_date, body.to_date)
    daily = float(worker.get("daily_wage", 0) or 0)
    half = float(worker.get("half_rate", 0) or 0)
    ot = float(worker.get("overtime_rate", 0) or 0)
    amt_present = counts["P"] * daily
    amt_half = counts["H"] * half
    amt_ot = counts["O"] * ot
    total = amt_present + amt_half + amt_ot
    now = datetime.now(timezone.utc)
    ref = await _next_ref(now.strftime("%Y%m%d"))
    doc = {
        "ref": ref,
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
        "daily_wage": daily,
        "half_rate": half,
        "overtime_rate": ot,
        "amt_present": amt_present,
        "amt_half": amt_half,
        "amt_overtime": amt_ot,
        "total": total,
        "created_at": now,
    }
    await db.statements.insert_one(doc)
    doc.pop("_id", None)
    doc["created_at"] = now.isoformat()
    return doc


@api_router.get("/statements")
async def list_statements(_: Annotated[dict, Depends(current_owner)]):
    cursor = db.statements.find({}, {"_id": 0}).sort("created_at", DESCENDING).limit(100)
    out = []
    async for d in cursor:
        if isinstance(d.get("created_at"), datetime):
            d["created_at"] = d["created_at"].isoformat()
        out.append(d)
    return out


@api_router.delete("/statements/{ref}")
async def delete_statement(ref: str, _: Annotated[dict, Depends(current_owner)]):
    res = await db.statements.delete_one({"ref": ref})
    if res.deleted_count == 0:
        raise HTTPException(404, "Not found")
    return {"ok": True}


# ----- Export -----
@api_router.get("/export/json")
async def export_json(_: Annotated[dict, Depends(current_owner)]):
    workers = [w async for w in db.workers.find({}, {"_id": 0})]
    attendance = [a async for a in db.attendance.find({}, {"_id": 0})]
    statements = [s async for s in db.statements.find({}, {"_id": 0})]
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
async def export_excel(_: Annotated[dict, Depends(current_owner)]):
    workers = [w async for w in db.workers.find({}, {"_id": 0})]
    attendance = [a async for a in db.attendance.find({}, {"_id": 0})]
    statements = [s async for s in db.statements.find({}, {"_id": 0})]
    for lst in (workers, attendance, statements):
        for d in lst:
            for k, v in list(d.items()):
                if isinstance(v, datetime):
                    d[k] = v.isoformat()
    buf = io.BytesIO()
    with pd.ExcelWriter(buf, engine="openpyxl") as w:
        pd.DataFrame(workers).to_excel(w, index=False, sheet_name="Workers")
        pd.DataFrame(attendance).to_excel(w, index=False, sheet_name="Attendance")
        pd.DataFrame(statements).to_excel(w, index=False, sheet_name="Statements")
    buf.seek(0)
    return StreamingResponse(
        buf,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": "attachment; filename=sunshine_export.xlsx"},
    )


# ----- Seed -----
async def seed_data():
    # Seed owner
    if not await db.owners.find_one({}):
        await db.owners.insert_one(
            {
                "username": "admin",
                "password_hash": hash_password("sunshine123"),
                "token_version": 1,
                "created_at": datetime.now(timezone.utc),
            }
        )
        logging.getLogger(__name__).info("Seeded owner: admin / sunshine123")
    # Seed 2 demo workers
    count = await db.workers.count_documents({})
    if count == 0:
        demos = [
            {
                "id": str(uuid.uuid4()),
                "name": "Ramesh Kumar",
                "mobile": "9876543210",
                "photo_url": None,
                "daily_wage": 500,
                "half_rate": 250,
                "overtime_rate": 150,
                "notes": "Mason, team lead",
                "created_at": datetime.now(timezone.utc),
            },
            {
                "id": str(uuid.uuid4()),
                "name": "Suresh Patel",
                "mobile": "9123456780",
                "photo_url": None,
                "daily_wage": 450,
                "half_rate": 225,
                "overtime_rate": 120,
                "notes": "Helper",
                "created_at": datetime.now(timezone.utc),
            },
        ]
        await db.workers.insert_many(demos)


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
        await seed_data()
    except Exception as e:
        logger.error("Seed failed: %s", e)


@app.on_event("shutdown")
async def shutdown_db_client():
    app.state.index_task.cancel()
    with suppress(asyncio.CancelledError):
        await app.state.index_task
    client.close()
