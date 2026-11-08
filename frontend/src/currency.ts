// Indian numbering: ₹1,23,456.78 and amount in words (Indian system)

export function formatINR(n: number): string {
  if (!isFinite(n)) return "₹0";
  const neg = n < 0;
  const v = Math.abs(n);
  const whole = Math.floor(v);
  const dec = Math.round((v - whole) * 100);
  const s = String(whole);
  let out = "";
  if (s.length <= 3) out = s;
  else {
    const last3 = s.slice(-3);
    const rest = s.slice(0, -3);
    out = rest.replace(/\B(?=(\d{2})+(?!\d))/g, ",") + "," + last3;
  }
  const decStr = dec > 0 ? "." + String(dec).padStart(2, "0") : ".00";
  return `${neg ? "-" : ""}₹${out}${decStr}`;
}

const ones = [
  "", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine",
  "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen",
  "Seventeen", "Eighteen", "Nineteen",
];
const tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

function two(n: number): string {
  if (n < 20) return ones[n];
  const t = Math.floor(n / 10);
  const o = n % 10;
  return tens[t] + (o ? " " + ones[o] : "");
}

function three(n: number): string {
  const h = Math.floor(n / 100);
  const rest = n % 100;
  let s = "";
  if (h) s += ones[h] + " Hundred";
  if (rest) s += (s ? " " : "") + two(rest);
  return s;
}

export function amountInWords(num: number): string {
  if (!isFinite(num)) return "Zero Only";
  const rupees = Math.floor(Math.abs(num));
  const paise = Math.round((Math.abs(num) - rupees) * 100);
  if (rupees === 0 && paise === 0) return "Rupees Zero Only";

  let n = rupees;
  const parts: string[] = [];

  const crore = Math.floor(n / 10000000);
  n = n % 10000000;
  if (crore) parts.push(three(crore) + " Crore");

  const lakh = Math.floor(n / 100000);
  n = n % 100000;
  if (lakh) parts.push(three(lakh) + " Lakh");

  const thousand = Math.floor(n / 1000);
  n = n % 1000;
  if (thousand) parts.push(three(thousand) + " Thousand");

  if (n) parts.push(three(n));

  let words = "Rupees " + parts.join(" ");
  if (paise) words += " and " + two(paise) + " Paise";
  words += " Only";
  return words;
}
