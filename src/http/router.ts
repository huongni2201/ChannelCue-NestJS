import { flushDb, log } from "../core/store.js";

const routes = [];
export function route(method, pattern, handler) {
  // Chặn ngay lúc nạp module: hai route cùng method + cùng regex thì bản thứ hai
  // không bao giờ chạy (dispatch dừng ở match đầu). Đây chính là lỗi từng làm
  // /api/extension/sync và /api/custom-ops âm thầm mất phần chống trùng.
  const dup = routes.find((r) => r.method === method && r.pattern.source === pattern.source);
  if (dup) {
    throw new Error(
      `Route trùng: ${method} ${pattern.source} đã đăng ký trước đó. ` +
        `Xoá bản cũ hoặc đổi đường dẫn — bản thứ hai sẽ không bao giờ chạy.`,
    );
  }
  routes.push({ method, pattern, handler });
}

export function send(res, status, body, headers = {}) {
  const isJson = typeof body === "object" && !Buffer.isBuffer(body);
  res.writeHead(status, {
    "content-type": isJson ? "application/json; charset=utf-8" : "text/plain; charset=utf-8",
    "cache-control": "no-store",
    ...headers,
  });
  res.end(isJson ? JSON.stringify(body) : body);
}

export function cors(req, res) {
  const origin = req.headers.origin || "";
  if (/^chrome-extension:\/\//.test(origin) || /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin)) {
    res.setHeader("access-control-allow-origin", origin);
    res.setHeader("access-control-allow-methods", "GET,POST,PATCH,DELETE,OPTIONS");
    res.setHeader("access-control-allow-headers", "content-type");
    res.setHeader("access-control-max-age", "600");
  }
}

export async function readJson(req, limit = 64 * 1024 * 1024) {
  let size = 0;
  const chunks = [];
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
function runRoute(route, match, req, res, pathname, url) {
  Promise.resolve()
    .then(() => route.handler(req, match.slice(1), url))
    .then(async (result) => {
      if (req.method !== "GET") await flushDb();
      if (result && typeof result === "object" && "status" in result && "body" in result) {
        send(res, result.status, result.body, result.headers || {});
      } else {
        send(res, 200, result ?? { ok: true });
      }
    })
    .catch((err) => {
      log("error", `${req.method} ${pathname}: ${err.message}`);
      send(res, err.status || 400, { error: err.message });
    });
}

/** Tìm route khớp rồi chạy; trả true nếu có route nhận request. */
export function dispatch(req, res, pathname, url) {
  for (const r of routes) {
    if (r.method !== req.method) continue;
    const match = pathname.match(r.pattern);
    if (!match) continue;
    runRoute(r, match, req, res, pathname, url);
    return true;
  }
  return false;
}
