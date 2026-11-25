// One HTTP client factory for every part of the web UI. Each backend answers errors in its own field
// (`error` for the Social API, `loi` for Kênh Chat and Dựng video); the factory turns that into a plain ApiError.
import axios, { type AxiosRequestConfig } from "axios";

export class ApiError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

export interface HttpOptions {
  /** Prefix for every URL ("" = same path as the page, so the UI also works behind a prefix such as /video-studio/). */
  baseURL?: string;
  /** Field of an error body that carries the message. */
  errorField: "error" | "loi";
  /** Message when the body has none. */
  fallbackError?: (status: number) => string;
}

export type Method = "GET" | "POST" | "PATCH" | "DELETE";

export function createHttp({ baseURL = "", errorField, fallbackError = (status) => `HTTP ${status}` }: HttpOptions) {
  const client = axios.create({
    baseURL,
    // Never throw on status: the body of a 4xx/5xx is what explains it. Keep empty/non-JSON bodies readable too.
    validateStatus: () => true,
    transformResponse: [(raw) => { if (typeof raw !== "string" || !raw) return {}; try { return JSON.parse(raw); } catch { return { raw }; } }],
  });

  async function request<T = any>(config: AxiosRequestConfig, failure = fallbackError): Promise<T> {
    const res = await client.request(config);
    if (res.status >= 400) throw new ApiError(res.data?.[errorField] || failure(res.status), res.status);
    return res.data as T;
  }

  return {
    request,
    /** JSON call. A body makes it a POST unless `method` says otherwise. */
    json: <T = any>(method: Method, url: string, body?: unknown) => request<T>({ method, url, data: body || undefined }),
    /** GET without a body, POST with one. */
    call: <T = any>(url: string, body?: unknown) => request<T>({ url, method: body === undefined ? "GET" : "POST", data: body }),
    /** Raw file body (PDF, Word, Excel, images, video); the file name travels in the query string or the URL. */
    upload: <T = any>(url: string, file: File, config: AxiosRequestConfig = {}, failure?: (status: number) => string) =>
      request<T>({ ...config, url, method: "POST", data: file, headers: { "Content-Type": file.type || "application/octet-stream", ...config.headers } }, failure),
    /** Change the prefix at runtime (the staff page may be served by chat-hub on its own port). */
    setBaseURL: (base: string) => { client.defaults.baseURL = base; },
    get baseURL() { return client.defaults.baseURL ?? ""; },
  };
}
