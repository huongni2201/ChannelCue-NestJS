import { getDb, saveDb, log } from "../../../infrastructure/store.js";
import { nowIso, id, truncate, mergeSetCookie, parseCookies } from "../../../infrastructure/util.js";
import { sanitizeUrl } from "../../../infrastructure/logger.js";
import { getOp, validateParams } from "../platforms/ops.js";
import { getAccount } from "../accounts/accounts.js";
import { executeOp, prepareRequest } from "../platforms/executor.js";
import { bridgeStats } from "../platforms/bridge.js";
import { automationBlock } from "../accounts/guard.js";
import { withAccountLock } from "./account-locks.js";
import type { BrowserAccount } from "../social/browser-session.js";

import { appendRun, tailRuns } from "../../../infrastructure/state-store.js";
import { checkRate, noteAction } from "../platforms/tiktok-rate.js";
export { tailRuns };

/** Execute one op for one account. Updates account health/stats/cookies. */
type OperationResult = {
  ok: boolean; error?: string | null; id?: string; accountLabel?: string;
  status?: number; statusText?: string; response?: {body: string; headers: unknown};
  validation?: boolean; referenceOnly?: boolean; captureNeeded?: boolean; limit?: boolean;
};
const MAX_PACE_WAIT_MS = 60_000;

export async function runOp({ accountId, opId, params = {}, source = "ui", jobId = null, saveCookies = true, mode = "server" }: {
  accountId: string;
  opId: string;
  params?: Record<string, any>;
  source?: string;
  jobId?: string | null;
  saveCookies?: boolean;
  mode?: string;
}): Promise<OperationResult> {
  const account = getAccount(accountId);
  if (!account) throw new Error("không tìm thấy account");
  const d = getDb();
  const op = getOp(account.platform, opId, { customOps: d.customOps });
  if (!op) throw new Error(`không có op "${opId}" cho ${account.platform}`);

  const errors = validateParams(op, params);
  if (errors.length) {
    const message = errors.join("; ");
    log("warn", `Chạy ${account.label}/${opId} bị chặn: ${message}`, { accountId });
    return { ok: false, error: message, validation: true };
  }

  if (op.referenceOnly) {
    const message = `op "${op.label || opId}" chỉ là bản ghi tham khảo: ${op.referenceReason || "cần ngữ cảnh trình duyệt"}`;
    log("warn", message, { accountId, opId });
    return { ok: false, error: message, referenceOnly: true };
  }

  if (op.captureNeeded) {
    const message = `op "${op.label || opId}" cần ghi request trước (mục Ghi request, endpoint chưa xác định)`;
    log("warn", message, { accountId, opId });
    return { ok: false, error: message, captureNeeded: true };
  }

  const why = automationBlock(accountId);
  if (why) {
    log("warn", `Chạy ${account.label}/${opId} bị chặn: ${why}`, { accountId, opId });
    return { ok: false, error: why, limit: true };
  }

  if (account.platform === "tiktok") {
    // TikTok phạt burst: chờ đủ nhịp; phải chờ lâu hơn một nhịp (hết lượt ngày) thì thôi.
    let rate = checkRate(accountId, { action: opId });
    while (!rate.allowed && rate.waitMs <= MAX_PACE_WAIT_MS) {
      await new Promise((resolve) => setTimeout(resolve, rate.waitMs));
      rate = checkRate(accountId, { action: opId });
    }
    if (!rate.allowed) {
      log("warn", `Chạy ${account.label}/${opId} bị chặn: ${rate.reason}`, { accountId, opId });
      return { ok: false, error: rate.reason, limit: true };
    }
    noteAction(accountId, { action: opId });   // ghi trước khi gọi để hai lượt song song không chen nhau
  }

  const run = { id: id("run"), at: nowIso(), jobId, source, accountId, platform: account.platform, accountLabel: account.label, opId, opLabel: op.label || opId, params };
  let result;
  if (mode === "browser") {
    result = await executeInBrowser({ account, op, params, settings: d.settings });
  } else {
    result = await executeOp({ account, op, params, settings: d.settings });
  }
  account.lastUsedAt = nowIso();
  account.stats = account.stats || { runs: 0, ok: 0, fail: 0 };
  account.stats.runs += 1;
  if (result.ok) account.stats.ok += 1;
  else account.stats.fail += 1;
  if (saveCookies && "setCookies" in result && result.setCookies?.length) { account.cookies = mergeSetCookie(parseCookies(account.cookies), result.setCookies); delete account.cookies.i_user; }
  saveDb();

  const raw = {
    ...run,
    ok: result.ok,
    status: result.status,
    statusText: result.statusText || result.error || "",
    durationMs: result.durationMs,
    request: result.request,
    response: {
      headers: result.headers,
      body: truncate(String(result.body || ""), 50_000),
    },
    error: result.error || null,
  };
  // Graph nhận token trên URL (cả `paging.next` trong phản hồi): che trước khi lưu và trả về.
  const record: typeof raw = JSON.parse(sanitizeUrl(JSON.stringify(raw)));
  await appendRun(record);
  log(result.ok ? "info" : "warn", `${account.label} → ${op.label || opId}: ${result.ok ? "OK" : "FAIL"} (${result.status || result.error})`, {
    runId: record.id,
    accountId,
    opId,
  });
  return record;
}

/** Cho lời gọi thẳng (HTTP, trợ lý AI): giữ cùng khoá tài khoản với hàng đợi; đang bận thì không chạy. */
export async function runOpLocked(args: Parameters<typeof runOp>[0]): Promise<OperationResult> {
  const got = await withAccountLock(args.accountId, `chạy ${args.opId}`, () => runOp(args));
  return got.ok ? got.value : { ok: false, error: got.reason, limit: true };
}

export async function runStats() {
  const runs = await tailRuns({ limit: 500 });
  const total = runs.length;
  const ok = runs.filter((r) => r.ok).length;
  return { total, ok, fail: total - ok, recent: runs.slice(0, 10) };
}

/**
 * Run the op inside the account's own browser profile.
 * The request keeps the page cookies, TLS fingerprint and IP, which is what
 * Facebook/TikTok anti-automation checks look at.
 */
export async function executeInBrowser({ account, op, params, settings }: { account: Record<string, any>; op: Record<string, any>; params: Record<string, any>; settings: Record<string, any> }) {
  const prepared = prepareRequest({ account, op, params, settings, includeCookieHeader: false });
  if (Buffer.isBuffer(prepared.body)) {
    return {
      ok: false,
      error: "op dạng multipart chỉ chạy được ở server (cần upload file từ UI)",
      durationMs: 0,
      request: { method: prepared.method, url: prepared.url, headers: {}, bodyPreview: "[multipart]" },
    };
  }
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(prepared.headers)) {
    if (k === "cookie" || k === "host" || k === "content-length") continue;
    headers[k] = String(v);
  }
  const request = {
    url: prepared.url,
    method: prepared.method,
    headers,
    body: prepared.body == null ? null : String(prepared.body),
    timeoutMs: Number(op.timeoutMs || account.timeoutMs || settings.requestTimeoutMs || 30000),
  };
  const { fetchInBrowser } = await import("../social/browser-tasks.js");
  const res = await fetchInBrowser(account as BrowserAccount, request);
  return {
    ok: Boolean(res.ok),
    status: res.status || 0,
    statusText: res.statusText || res.error || "",
    error: res.error || null,
    durationMs: res.durationMs || 0,
    headers: res.headers || {},
    body: res.body || "",
    request: {
      method: request.method,
      url: request.url,
      headers: Object.fromEntries(Object.entries(headers).map(([k, v]) => [k, String(v).slice(0, 120)])),
      bodyPreview: request.body ? truncate(request.body, 2000) : null,
      executedIn: "browser",
    },
  };
}

export { bridgeStats };
