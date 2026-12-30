import { getDb, saveDb, log } from "../../../infrastructure/store.js";
import { checkFacebookSession } from "../social/browser.js";
import * as tasks from "../queue/tasks.js";

/**
 * Theo dõi sức khỏe phiên tài khoản Facebook định kỳ.
 * - Mỗi tài khoản kiểm mỗi 6 giờ + ngẫu nhiên 0–60 phút.
 * - Mỗi vòng kiểm tối đa 1 tài khoản, bỏ qua tài khoản đang bị khóa trình duyệt.
 * - Chỉ đọc (checkFacebookSession), không bấm gì trên Facebook.
 */
const CHECK_INTERVAL_MS = 6 * 3600_000;
const JITTER_MS = 3600_000;
const TICKER_INTERVAL_MS = 10 * 60_000;

type HealthStatus = "ok" | "expired" | "checkpoint" | "resting" | "error";

interface Health {
  status: HealthStatus;
  note: string;
  checkedAt: string;
  nextAt: string;
}

interface SessionCheckResult {
  ok: boolean;
  verdict?: string;
  url?: string;
  error?: string;
}

interface HealthCheckOptions {
  checker?: (account: any) => Promise<SessionCheckResult>;
  rand?: () => number;
}

export function classify(
  r: { ok: boolean; url?: string; error?: string } | Error,
  blockedUntil: string | undefined,
  now: number,
): Pick<Health, "status" | "note"> {
  if (r instanceof Error) {
    return { status: "error", note: `Không kiểm được: ${r.message || String(r)}` };
  }
  if (!r.ok) {
    if (/\/checkpoint/i.test(r.url || "") || /checkpoint/i.test(r.error || "")) {
      return { status: "checkpoint", note: "Checkpoint — mở Facebook để xác minh" };
    }
    return { status: "expired", note: "Hết phiên — đăng nhập lại" };
  }
  const blockedMs = blockedUntil ? Date.parse(blockedUntil) : NaN;
  if (Number.isFinite(blockedMs) && blockedMs > now) {
    const until = new Date(blockedMs).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
    return { status: "resting", note: `Đang nghỉ tới ${until} vì vừa bị chặn` };
  }
  return { status: "ok", note: "" };
}

export function dueAccounts(
  accounts: { id: string; platform: string; health?: Health }[],
  now: number,
): string[] {
  for (const acc of accounts) {
    if (acc.platform !== "facebook") continue;
    const nextMs = acc.health?.nextAt ? Date.parse(acc.health.nextAt) : NaN;
    if (!Number.isFinite(nextMs) || nextMs <= now) return [acc.id];
  }
  return [];
}

function nextCheckAt(now: number, status: HealthStatus, blockedUntil: string | undefined, rand: () => number): string {
  const jitter = Math.floor(Math.max(0, Math.min(1, rand())) * JITTER_MS);
  let nextMs = now + CHECK_INTERVAL_MS + jitter;
  if (status === "resting" && blockedUntil) {
    const blockedMs = Date.parse(blockedUntil);
    if (Number.isFinite(blockedMs) && blockedMs > now) {
      nextMs = Math.min(nextMs, blockedMs);
    }
  }
  return new Date(nextMs).toISOString();
}

export function buildHealth(
  result: SessionCheckResult | Error,
  blockedUntil: string | undefined,
  now = Date.now(),
  rand: () => number = Math.random,
): Health {
  const { status, note } = classify(result, blockedUntil, now);
  return { status, note, checkedAt: new Date(now).toISOString(), nextAt: nextCheckAt(now, status, blockedUntil, rand) };
}

export async function checkHealth(
  accountId: string,
  now = Date.now(),
  opts: HealthCheckOptions = {},
): Promise<Health> {
  const acc = (getDb().accounts || []).find((a) => a.id === accountId);
  if (!acc) throw new Error("không tìm thấy tài khoản");
  if (acc.platform !== "facebook") throw new Error("chỉ hỗ trợ kiểm sức khỏe tài khoản Facebook");

  const checker = opts.checker ?? checkFacebookSession;
  const rand = opts.rand ?? Math.random;

  const initialBlockedMs = acc.blockedUntil ? Date.parse(acc.blockedUntil) : NaN;
  const resting = Number.isFinite(initialBlockedMs) && initialBlockedMs > now;
  let result: SessionCheckResult | Error;
  if (resting) {
    // Tài khoản đang nghỉ vì bị chặn: không mở trình duyệt chạm vào Facebook.
    result = { ok: true };
  } else {
    const locked = await tasks.withAccountLock(accountId, "kiểm sức khỏe", async () => {
      try {
        return await checker(acc);
      } catch (err: any) {
        if (err?.skipped) throw err;   // chưa kiểm được gì: thử lại nhịp sau, không ghi "error"
        return err instanceof Error ? err : new Error(String(err));
      }
    });
    if (!locked.ok) {
      throw Object.assign(new Error(locked.reason), { skipped: true });
    }
    result = locked.value;
  }

  // Đọc lại tài khoản sau khi kiểm xong; tài khoản đã bị xóa thì bỏ qua, không ghi.
  const fresh = (getDb().accounts || []).find((a) => a.id === accountId);
  const blockedUntil = fresh ? fresh.blockedUntil : acc.blockedUntil;
  const health = buildHealth(result, blockedUntil, now, rand);
  const { status, note } = health;

  if (fresh) {
    fresh.health = health;
    // Màn Tài khoản đọc `status`: chỉ đổi khi đã thật sự kiểm được phiên.
    if (!resting && !(result instanceof Error)) {
      fresh.status = result.ok ? "ok" : "bad";
      fresh.statusText = result.ok ? "Còn phiên (kiểm tra bằng trình duyệt)" : note;
      fresh.lastCheckedAt = health.checkedAt;
    }
    saveDb("accounts");
    if (status !== "ok") {
      log("warn", `Sức khỏe ${fresh.label || fresh.id}: ${note}`, { accountId, status });
    }
  }

  return health;
}

export async function healthTick(now = Date.now(), opts: HealthCheckOptions = {}): Promise<number> {
  const locked = new Set((await tasks.accountLockSnapshot()).map((l) => l.accountId));
  const candidates = (getDb().accounts || []).filter((a) => !locked.has(a.id) && !a.extra?.pendingLogin);
  const ids = dueAccounts(candidates, now);
  if (!ids.length) return 0;
  try {
    await checkHealth(ids[0], now, opts);
    return 1;
  } catch (err: any) {
    if (err?.skipped) return 0;
    throw err;
  }
}

export function startHealth(): void {
  tasks.registerTicker("health", TICKER_INTERVAL_MS, () => healthTick());
}

export function healthSummary(): { id: string; label: string; health: Health | null }[] {
  return (getDb().accounts || [])
    .filter((a) => a.platform === "facebook")
    .map((a) => ({
      id: a.id,
      label: a.label || a.id,
      health: a.health ?? null,
    }));
}
