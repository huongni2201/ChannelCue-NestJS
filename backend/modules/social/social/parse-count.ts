// Tách riêng để browser.ts không import competitors.ts (tránh vòng import).
export function parseCount(s: string): number | null {
  const raw = String(s || "").trim();
  if (!raw) return null;
  const m = raw.match(/(\d+(?:[.,]\d+)*)\s*(triệu|tr|nghìn|ngàn|tỷ|ty|[kmbn])?(?![\p{L}\d])/iu);
  if (!m) return null;
  const numStr = m[1];
  const unit = (m[2] || "").toLowerCase();
  let mult = 1;
  if (unit === "k" || unit === "n" || unit === "nghìn" || unit === "ngàn") mult = 1_000;
  else if (unit === "m" || unit === "tr" || unit === "triệu") mult = 1_000_000;
  else if (unit === "b" || unit === "tỷ" || unit === "ty") mult = 1_000_000_000;

  let normalized: string;
  if (mult > 1) {
    const parts = numStr.split(/[.,]/);
    normalized = parts.length === 2 ? `${parts[0]}.${parts[1]}` : numStr.replace(/[.,]/g, "");
  } else if (/^\d{1,3}([.,]\d{3})+$/.test(numStr)) {
    normalized = numStr.replace(/[.,]/g, "");
  } else {
    normalized = numStr.replace(",", ".");
  }
  const val = Number(normalized) * mult;
  return Number.isFinite(val) ? Math.round(val) : null;
}
