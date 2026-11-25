import axios from "axios";
import { createLogger, sanitizeUrl } from "./logger.js";

const netLog = createLogger("http-out");

// Shared outbound HTTP client. Behaves like fetch: it never throws on a non-2xx status (callers read `.status`);
// network errors and timeouts still throw. Accept is "any" as fetch sent, so scraped sites answer the same way.
// `timeout` is an idle-socket timeout, not a total deadline.
export const http = axios.create({ validateStatus: () => true, headers: { common: { Accept: "*/*" } } });

http.interceptors.request.use((config) => {
  (config as unknown as { _startedAt?: number })._startedAt = Date.now();
  return config;
});

http.interceptors.response.use(
  (res) => {
    const started = (res.config as unknown as { _startedAt?: number })._startedAt;
    const durationMs = started ? Date.now() - started : undefined;
    const method = String(res.config.method || "GET").toUpperCase();
    const url = sanitizeUrl(String(res.config.url || ""));
    if (res.status >= 500 || (durationMs && durationMs > 5000)) {
      netLog.warn(`${method} ${url} → ${res.status}`, { durationMs });
    } else {
      netLog.debug(`${method} ${url} → ${res.status}`, { durationMs });
    }
    return res;
  },
  (err) => {
    const cfg = err?.config || {};
    const started = (cfg as { _startedAt?: number })._startedAt;
    const durationMs = started ? Date.now() - started : undefined;
    const method = String(cfg.method || "GET").toUpperCase();
    const url = sanitizeUrl(String(cfg.url || ""));
    netLog.warn(`${method} ${url} failed: ${err?.message || err}`, { durationMs, code: err?.code });
    return Promise.reject(err);
  },
);
