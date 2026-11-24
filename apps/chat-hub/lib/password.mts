import crypto from "node:crypto";

export const hashPassword = (password, salt = crypto.randomBytes(12).toString("hex")) => salt + ":" + crypto.scryptSync(String(password), salt, 32).toString("hex");
export function verifyPassword(password, stored) {
  const [salt, hash] = String(stored || "").split(":");
  if (!salt || !hash) return false;
  const actual = Buffer.from(hashPassword(password, salt).split(":")[1], "hex"), expected = Buffer.from(hash, "hex");
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}
