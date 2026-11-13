// Build the HTML for the wage statement PDF (A4, matches reference layout)
import { formatINR, amountInWords } from "./currency";
import { LOGO_URL } from "./theme";

export type StatementData = {
  ref: string;
  worker_name: string;
  worker_mobile: string;
  from_date: string;
  to_date: string;
  total_days: number;
  period: { years: number; months: number; days: number; total_days: number };
  present: number;
  absent: number;
  half: number;
  overtime: number;
  daily_wage: number;
  half_rate: number;
  overtime_rate: number;
  amt_present: number;
  amt_half: number;
  amt_overtime: number;
  upad?: number; // advance already paid; missing on statements made before this field existed
  total: number;
  created_at?: string;
};

function fmtDate(d: string) {
  // YYYY-MM-DD -> DD MMM YYYY
  const [y, m, dd] = d.split("-");
  const months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  return `${dd} ${months[parseInt(m,10)-1]} ${y}`;
}

function fmtGenerated(iso?: string) {
  const d = iso ? new Date(iso) : new Date();
  // Convert to IST
  const ist = new Date(d.getTime() + (5.5 * 60 * 60 * 1000 + (d.getTimezoneOffset() * 60 * 1000)));
  const dd = String(ist.getUTCDate()).padStart(2, "0");
  const months = ["January","February","March","April","May","June","July","August","September","October","November","December"];
  const mo = months[ist.getUTCMonth()];
  const yr = ist.getUTCFullYear();
  let hh = ist.getUTCHours();
  const mm = String(ist.getUTCMinutes()).padStart(2, "0");
  const ap = hh >= 12 ? "PM" : "AM";
  hh = hh % 12 || 12;
  return `${dd} ${mo} ${yr}, ${String(hh).padStart(2,"0")}:${mm} ${ap} IST`;
}

function periodText(p: { years: number; months: number; days: number; total_days: number }) {
  const parts: string[] = [];
  if (p.years) parts.push(`${p.years} year${p.years > 1 ? "s" : ""}`);
  if (p.months) parts.push(`${p.months} month${p.months > 1 ? "s" : ""}`);
  parts.push(`${p.days} day${p.days !== 1 ? "s" : ""}`);
  return `${parts.join(", ")} (${p.total_days} days)`;
}

export function buildStatementHtml(s: StatementData): string {
  const upad = s.upad ?? 0;
  const calc = `(${s.present} × ${s.daily_wage}) + (${s.half} × ${s.half_rate}) + (${s.overtime} × ${s.overtime_rate}) − Upad = ${formatINR(s.amt_present)} + ${formatINR(s.amt_half)} + ${formatINR(s.amt_overtime)} − ${formatINR(upad)} = ${formatINR(s.total)}`;
  const words = s.total < 0 ? `Minus ${amountInWords(Math.abs(s.total))}` : amountInWords(s.total);
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<style>
  @page { size: A4; margin: 0; }
  * { box-sizing: border-box; }
  body { font-family: 'Helvetica', 'Arial', sans-serif; margin: 0; padding: 0; color: #3B2A1A; background: #fff; }
  .page { padding: 32px 36px 24px; }
  .header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; }
  .logo { width: 110px; height: auto; }
  .brand { text-align: right; }
  .title { font-size: 16px; font-weight: 700; letter-spacing: 0.5px; color: #3B2A1A; margin: 0; }
  .company { font-size: 12px; color: #E8892B; font-weight: 600; margin-top: 2px; }
  .orangebar { height: 5px; background: #E8892B; border-radius: 3px; margin: 12px 0 16px; }
  .refrow { display: flex; justify-content: space-between; font-size: 11px; margin-bottom: 14px; color: #3B2A1A; }
  .refrow b { font-weight: 700; }
  .section-label { font-size: 10px; font-weight: 700; color: #7A7068; letter-spacing: 1px; margin: 14px 0 6px; }
  .wdbox { border: 1px solid #E5DACE; border-radius: 12px; padding: 14px 16px; }
  .wdrow { display: flex; justify-content: space-between; font-size: 11px; margin: 4px 0; }
  .wdrow .k { color: #7A7068; }
  .wdrow .v { color: #3B2A1A; font-weight: 600; max-width: 60%; text-align: right; }
  .summary { display: flex; gap: 8px; margin-top: 8px; }
  .sbox { flex: 1; background: #FFF3E3; border-radius: 10px; padding: 10px; text-align: center; }
  .sbox .lbl { font-size: 9px; color: #7A7068; text-transform: uppercase; letter-spacing: 0.5px; }
  .sbox .val { font-size: 20px; font-weight: 700; color: #3B2A1A; margin-top: 4px; }
  .table { width: 100%; border-collapse: collapse; margin-top: 8px; border-radius: 10px; overflow: hidden; }
  .table th { background: #E8892B; color: #fff; font-size: 11px; font-weight: 700; padding: 10px 12px; text-align: left; }
  .table th:nth-child(2), .table th:nth-child(3), .table th:nth-child(4) { text-align: right; }
  .table td { padding: 10px 12px; font-size: 11px; color: #3B2A1A; }
  .table td:nth-child(2), .table td:nth-child(3), .table td:nth-child(4) { text-align: right; }
  .table tr:nth-child(odd) td { background: #FFF3E3; }
  .table tr:nth-child(even) td { background: #FFFFFF; }
  .table tr.upad td { color: #B3261E; font-weight: 600; }
  .totalbar { background: #3B2A1A; color: #FFCFA2; display: flex; justify-content: space-between; align-items: center; padding: 14px 16px; border-radius: 10px; margin-top: 10px; }
  .totalbar .lbl { font-size: 12px; font-weight: 700; letter-spacing: 1px; color: #FFF3E3; }
  .totalbar .amt { font-size: 18px; font-weight: 700; color: #FFCC99; }
  .calc { font-size: 10px; margin-top: 10px; color: #3B2A1A; }
  .calc b { color: #7A7068; font-weight: 700; }
  .words { font-size: 11px; margin-top: 6px; color: #3B2A1A; }
  .signs { display: flex; justify-content: space-between; margin-top: 40px; font-size: 10px; color: #3B2A1A; }
  .signbox { width: 45%; text-align: center; }
  .signline { border-top: 1px solid #3B2A1A; margin-bottom: 6px; height: 1px; }
  .footerbar { height: 3px; background: #E8892B; border-radius: 2px; margin-top: 28px; }
  .footer { display: flex; justify-content: space-between; margin-top: 8px; font-size: 9px; color: #7A7068; }
</style>
</head>
<body>
  <div class="page">
    <div class="header">
      <img src="${LOGO_URL}" class="logo" />
      <div class="brand">
        <div class="title">WAGE &amp; ATTENDANCE STATEMENT</div>
        <div class="company">Sunshine Developers</div>
      </div>
    </div>
    <div class="orangebar"></div>
    <div class="refrow">
      <div><b>Statement Ref.</b> ${s.ref}</div>
      <div><b>Prepared On:</b> ${fmtGenerated(s.created_at)}</div>
    </div>

    <div class="section-label">WORKER DETAILS</div>
    <div class="wdbox">
      <div class="wdrow"><span class="k">Worker Name</span><span class="v">${s.worker_name}</span></div>
      <div class="wdrow"><span class="k">Mobile</span><span class="v">${s.worker_mobile}</span></div>
      <div class="wdrow"><span class="k">Statement Period</span><span class="v">${fmtDate(s.from_date)} — ${fmtDate(s.to_date)} • ${periodText(s.period)}</span></div>
      <div class="wdrow"><span class="k">Employer</span><span class="v">Sunshine Developers</span></div>
    </div>

    <div class="section-label">ATTENDANCE SUMMARY</div>
    <div class="summary">
      <div class="sbox"><div class="lbl">Total Days</div><div class="val">${s.total_days}</div></div>
      <div class="sbox"><div class="lbl">Present</div><div class="val">${s.present}</div></div>
      <div class="sbox"><div class="lbl">Absent</div><div class="val">${s.absent}</div></div>
      <div class="sbox"><div class="lbl">Half-time / Half-leave</div><div class="val">${s.half}</div></div>
      <div class="sbox"><div class="lbl">Overtime Days</div><div class="val">${s.overtime}</div></div>
    </div>

    <div class="section-label">WAGE CALCULATION</div>
    <table class="table">
      <thead><tr><th>Description</th><th>Days</th><th>Rate / Day</th><th>Amount</th></tr></thead>
      <tbody>
        <tr><td>Full days present</td><td>${s.present}</td><td>${formatINR(s.daily_wage)}</td><td>${formatINR(s.amt_present)}</td></tr>
        <tr><td>Half-time / half-leave days</td><td>${s.half}</td><td>${formatINR(s.half_rate)}</td><td>${formatINR(s.amt_half)}</td></tr>
        <tr><td>Overtime days</td><td>${s.overtime}</td><td>${formatINR(s.overtime_rate)}</td><td>${formatINR(s.amt_overtime)}</td></tr>
        <tr class="upad"><td>Less: Wages / Upad (advance paid)</td><td>—</td><td>—</td><td>− ${formatINR(upad)}</td></tr>
      </tbody>
    </table>

    <div class="totalbar">
      <div class="lbl">TOTAL WAGES PAYMENT</div>
      <div class="amt">${formatINR(s.total)}</div>
    </div>

    <div class="calc"><b>Calculation:</b> ${calc}</div>
    <div class="words"><b>Amount in words:</b> ${words}</div>

    <div class="signs">
      <div class="signbox"><div class="signline"></div>Worker Signature</div>
      <div class="signbox"><div class="signline"></div>Authorised Signatory — Sunshine Developers</div>
    </div>

    <div class="footerbar"></div>
    <div class="footer">
      <div>Sunshine Developers | Statement ${s.ref}</div>
      <div>Generated: ${fmtGenerated(s.created_at)}</div>
    </div>
  </div>
</body>
</html>`;
}