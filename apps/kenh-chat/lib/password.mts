import crypto from "node:crypto";

export const hashPassword = (mk, muoi = crypto.randomBytes(12).toString("hex")) => muoi + ":" + crypto.scryptSync(String(mk), muoi, 32).toString("hex");
export function verifyPassword(mk, bam) {
  const [muoi, h] = String(bam || "").split(":");
  if (!muoi || !h) return false;
  const a = Buffer.from(hashPassword(mk, muoi).split(":")[1], "hex"), b = Buffer.from(h, "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
