// All three services use the same error response field.
import axios, { type AxiosRequestConfig } from "axios";
import { fieldHeaders } from "./field.ts";

let writing = 0;
/** Số request khác GET đang chờ, mọi client. Dùng để hỏi trước khi đổi lĩnh vực làm mất kết quả đang chạy. */
export const pendingWrites = (): number => writing;

export class ApiError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

interface HttpOptions {
  /** Prefix for every URL ("" = same path as the page, so the UI also works behind a prefix such as /video-studio/). */
  baseURL?: string;
  /** Message when the body has none. */
  fallbackError?: (status: number) => string;
}

export type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export function createHttp({ baseURL = "", fallbackError = (status) => `HTTP ${status}` }: HttpOptions) {
  const client = axios.create({
    baseURL,
    // Never throw on status: the body of a 4xx/5xx is what explains it. Keep empty/non-JSON bodies readable too.
    validateStatus: () => true,
    transformResponse: [(raw: unknown) => {
      if (typeof raw !== "string") return raw ?? {};
      if (!raw) return {};
      try { return JSON.parse(raw); } catch { return { raw }; }
    }],
  });

  async function request<T = any>(config: AxiosRequestConfig, failure = fallbackError): Promise<T> {
    const write = (config.method ?? "GET").toUpperCase() !== "GET";
    if (write) writing++;
    try {
      // Mã lĩnh vực chốt lúc gọi: đổi lĩnh vực sau đó không đổi request đã bấm.
      const res = await client.request<unknown>({ ...config, headers: { ...config.headers, ...fieldHeaders() } });
      if (res.status >= 400) {
        const data = res.data;
        const message = data && typeof data === "object" ? (data as Record<string, unknown>).error : undefined;
        throw new ApiError(typeof message === "string" && message.trim() ? message : failure(res.status), res.status);
      }
      return res.data as T;
    } catch (error) {
      if (error instanceof ApiError || config.signal?.aborted) throw error;
      throw new ApiError("Không kết nối được máy chủ. Vui lòng thử lại.", 0);
    } finally {
      if (write) writing--;
    }
  }

  function json<T = any>(method: Method, url: string, body?: unknown) {
    const headers = body === undefined ? undefined : { "Content-Type": "application/json" };
    return request<T>({ method, url, headers, data: body });
  }

  return {
    request,
    /** Đọc nền có hạn: một kết nối treo không được làm lượt tải định kỳ đứng mãi. 0 = không giới hạn. */
    get: <T = unknown>(url: string, signal?: AbortSignal, timeout = 30_000) => request<T>({ method: "GET", url, signal, timeout }),
    blob: (url: string) => request<Blob>({ method: "GET", url, responseType: "blob" }),
    json,
    /** GET without a body, POST with one. */
    call: <T = any>(url: string, body?: unknown) => json<T>(body === undefined ? "GET" : "POST", url, body),
    /** Raw file body (PDF, Word, Excel, images, video); the file name travels in the query string or the URL. */
    upload: <T = any>(url: string, file: File, config: AxiosRequestConfig = {}, failure?: (status: number) => string) =>
      request<T>({ ...config, url, method: "POST", data: file, headers: { "Content-Type": file.type || "application/octet-stream", ...config.headers } }, failure),
    /** Change the prefix at runtime (the staff page may be served by chat-hub on its own port). */
    get baseURL() { return client.defaults.baseURL ?? ""; },
  };
}
