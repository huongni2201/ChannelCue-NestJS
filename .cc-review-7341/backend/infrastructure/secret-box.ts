import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { dbDir } from "./db.js";

/**
 * Mã hoá bí mật (cookie) trước khi ghi đĩa. Khoá không nằm trong bản sao lưu:
 * Windows bọc khoá bằng DPAPI (chỉ tài khoản Windows này mở được), hệ khác để ở ~/.channelcue (chmod 600).
 * Đặt CHANNELCUE_SECRET_KEY nếu cần mang dữ liệu sang máy khác.
 * shortcut: không chống được mã độc chạy cùng tài khoản người dùng; cần thì chuyển sang mật khẩu mở khoá.
 */
const PREFIX = "enc1:";
const WRONG_USER = 3;
const keys = new Map<string, Buffer>();

// DPAPI qua PowerShell có sẵn của Windows (đường dẫn đầy đủ để không chạy nhầm bản trong PATH).
function dpapi(action: "Protect" | "Unprotect", input: Buffer) {
  const exe = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  const script = `$ErrorActionPreference='Stop';Add-Type -AssemblyName System.Security;$b=[Convert]::FromBase64String([Console]::In.ReadLine());try{[Convert]::ToBase64String([Security.Cryptography.ProtectedData]::${action}($b,$null,'CurrentUser'))}catch{exit ${WRONG_USER}}`;
  const out = execFileSync(exe, ["-NoProfile", "-NonInteractive", "-Command", script], { input: input.toString("base64") + "\n", encoding: "utf8", timeout: 30_000, windowsHide: true });
  return Buffer.from(out.trim(), "base64");
}

function createKey(file: string) {
  const key = crypto.randomBytes(32);
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, (process.platform === "win32" ? dpapi("Protect", key) : key).toString("base64"), { mode: 0o600, flag: "wx" });
  return key;
}

function fileKey(file: string) {
  if (!fs.existsSync(file)) return createKey(file);
  const stored = Buffer.from(fs.readFileSync(file, "utf8"), "base64");
  if (process.platform !== "win32") return stored;
  try {
    return dpapi("Unprotect", stored);
  } catch (err) {
    // Chỉ thay khoá khi Windows từ chối giải mã (tệp chép từ máy khác); lỗi khác thì dừng, không đụng khoá.
    if ((err as { status?: number }).status !== WRONG_USER) throw err;
    fs.renameSync(file, `${file}.may-khac-${Date.now()}`);
    return createKey(file);
  }
}

function key(): Buffer {
  const secret = process.env.CHANNELCUE_SECRET_KEY;
  if (secret) return crypto.createHash("sha256").update(secret).digest();
  const file = process.platform === "win32" ? path.join(dbDir(), "secret.key") : path.join(os.homedir(), ".channelcue", "secret.key");
  let cached = keys.get(file);
  if (!cached) keys.set(file, cached = fileKey(file));
  return cached;
}

export function seal(text: string) {
  const k = key();
  // IV suy từ nội dung: cùng cookie ra cùng bản mã nên không bị ghi lại DB mỗi nhịp; IV chỉ lặp khi nội dung lặp.
  const iv = crypto.createHmac("sha256", k).update(text).digest().subarray(0, 12);
  const cipher = crypto.createCipheriv("aes-256-gcm", k, iv);
  const body = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  return PREFIX + Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64");
}

/** null = không giải được (khoá khác hoặc dữ liệu hỏng). */
export function unseal(sealed: string): string | null {
  if (!sealed.startsWith(PREFIX)) return null;
  const raw = Buffer.from(sealed.slice(PREFIX.length), "base64");
  const k = key();
  try {
    const decipher = crypto.createDecipheriv("aes-256-gcm", k, raw.subarray(0, 12), { authTagLength: 16 });
    decipher.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

export function writeSealedJson(file: string, value: unknown) {
  fs.writeFileSync(file, JSON.stringify({ sealed: seal(JSON.stringify(value)) }), { mode: 0o600 });
}

/** Đọc tệp phiên; tệp cũ dạng chữ thường được mã hoá lại ngay. */
export function readSealedJson(file: string): unknown {
  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  if (typeof data?.sealed !== "string") {
    writeSealedJson(file, data);
    return data;
  }
  const plain = unseal(data.sealed);
  if (plain === null) throw new Error("Phiên đã mã hoá trên máy khác, cần đăng nhập lại.");
  return JSON.parse(plain);
}
