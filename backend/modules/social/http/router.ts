import type { IncomingMessage, ServerResponse } from "node:http";
import { flushDb, saveDb } from "../../../infrastructure/store.js";
import { asError } from "../../../infrastructure/errors.js";
import { createLogger, errorMeta } from "../../../infrastructure/logger.js";
import { FIELD_HEADER } from "../../../../shared/fields.js";

const httpLog = createLogger("http");

type Handler = (req: IncomingMessage & {url: string}, params: string[], url: URL) => unknown;
type Route = {method: string; pattern: RegExp; handler: Handler};
const routes: Route[] = [];
export function route(method: string, pattern: RegExp, handler: Handler) {
  // Chặn ngay lúc nạp module: hai route cùng method + cùng regex thì bản thứ hai
  // không bao giờ chạy (dispatch dừng ở match đầu). Đây chính là lỗi từng làm
  // /api/custom-ops âm thầm mất phần chống trùng.
  const dup = routes.find((r) => r.method === method && r.pattern.source === pattern.source);
  if (dup) {
    throw new Error(
      `Route trùng: ${method} ${pattern.source} đã đăng ký trước đó. ` +
        `Xoá bản cũ hoặc đổi đường dẫn — bản thứ hai sẽ không bao giờ chạy.`,
    );
  }
  routes.push({ method, pattern, handler });
}

export function send(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
  const isJson = typeof body === "object" && !Buffer.isBuffer(body);
  res.writeHead(status, {
    "content-type": isJson ? "application/json; charset=utf-8" : "text/plain; charset=utf-8",
    "cache-control": "no-store",
    ...headers,
  });
  res.end(isJson ? JSON.stringify(body) : body);
}

// Không có đăng nhập, nên Origin là hàng rào duy nhất: chỉ chính dashboard (cổng này + Vite dev 5173).
// Thêm origin khác qua ALLOWED_ORIGINS.
function allowedOrigins() {
  const port = process.env.PORT || 8788;
  const extra = (process.env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);
  return new Set([...["127.0.0.1", "localhost"].flatMap((h) => [`http://${h}:${port}`, `http://${h}:5173`]), ...extra]);
}

export function isAllowedOrigin(origin: string) {
  return allowedOrigins().has(origin);
}

export function cors(req: IncomingMessage, res: ServerResponse) {
  const origin = req.headers.origin || "";
  if (isAllowedOrigin(origin)) {
    res.setHeader("access-control-allow-origin", origin);
    res.setHeader("access-control-allow-methods", "GET,POST,PATCH,DELETE,OPTIONS");
    res.setHeader("access-control-allow-headers", `content-type, ${FIELD_HEADER}`);
    res.setHeader("access-control-max-age", "600");
  }
}

export async function readJson(req: IncomingMessage, limit = 64 * 1024 * 1024) {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new Error("body quá lớn");
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  const text = Buffer.concat(chunks).toString("utf8");
  try {
    return JSON.parse(text);
  } catch {
    throw new Error("JSON không hợp lệ");
  }
}

// Chạy handler của route, rồi gửi kết quả: { status, body, headers } hoặc giá trị bất kỳ (200).
function runRoute(route: Route, match: RegExpMatchArray, req: IncomingMessage & {url: string}, res: ServerResponse, pathname: string, url: URL) {
  const started = Date.now();
  Promise.resolve()
    .then(() => route.handler(req, match.slice(1), url))
    .then(async (result) => {
      if (req.method !== "GET") {
        try { await flushDb(); } catch (caught) {
          saveDb();   // hẹn ghi lại
          // Thao tác đã chạy xong (có thể đã gửi hoặc đăng): trả 400 như lỗi nhập liệu thì người dùng sẽ bấm lại.
          throw Object.assign(new Error(`Đã thực hiện nhưng chưa lưu được xuống đĩa (${asError(caught).message}). Đừng bấm lại: app sẽ tự lưu lại, hãy kiểm tra ổ đĩa.`), { status: 500 });
        }
      }
      const durationMs = Date.now() - started;
      let status = 200;
      if (result && typeof result === "object" && "status" in result && "body" in result) {
        status = Number(result.status);
        send(res, status, result.body, "headers" in result ? result.headers as Record<string,string> : {});
      } else {
        send(res, 200, result ?? { ok: true });
      }
      if (status >= 500) httpLog.error(`${req.method} ${pathname} → ${status} (${durationMs}ms)`);
      else if (status >= 400) httpLog.warn(`${req.method} ${pathname} → ${status} (${durationMs}ms)`);
      else httpLog.debug(`${req.method} ${pathname} → ${status} (${durationMs}ms)`);
    })
    .catch((err) => {
      const durationMs = Date.now() - started;
      const status = err.status || 400;
      const lvl = status >= 500 ? "error" : "warn";
      httpLog[lvl](`${req.method} ${pathname} → ${status} (${durationMs}ms): ${err.message}`, errorMeta(err));
      send(res, status, { error: err.message });
    });
}

/** Tìm route khớp rồi chạy; trả true nếu có route nhận request. */
export function dispatch(req: IncomingMessage, res: ServerResponse, pathname: string, url: URL) {
  if (!req.url) return false;
  for (const r of routes) {
    if (r.method !== req.method) continue;
    const match = pathname.match(r.pattern);
    if (!match) continue;
    runRoute(r, match, req as IncomingMessage & {url: string}, res, pathname, url);
    return true;
  }
  return false;
}
