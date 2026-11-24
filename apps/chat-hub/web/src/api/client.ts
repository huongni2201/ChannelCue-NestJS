// HTTP client: one place that knows how requests fail and when the session has expired.
import axios from "axios";

export class ApiError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

let onSessionExpired: () => void = () => {};
export const setSessionExpiredHandler = (handler: () => void) => { onSessionExpired = handler; };

interface RequestOptions {
  /** When set the request is sent as a JSON POST. */
  body?: unknown;
  /** Login itself returns 401 for a wrong password; that must not look like an expired session. */
  ignoreUnauthorized?: boolean;
}

// Status handling lives below, so axios must not throw on non-2xx. Network failures still throw.
// Behind the Dashboard the app lives under /chat-hub, so API paths need that prefix; standalone it is "".
const http = axios.create({ validateStatus: () => true, baseURL: location.pathname.match(/^\/chat-hub(?=\/|$)/)?.[0] ?? "" });

export async function request<T>(url: string, { body, ignoreUnauthorized }: RequestOptions = {}): Promise<T> {
  const response = await http.request({ url, method: body === undefined ? "GET" : "POST", data: body });
  const json = typeof response.data === "object" && response.data ? response.data : {};
  if (response.status === 401 && !ignoreUnauthorized) {
    onSessionExpired();
    throw new ApiError("Phiên đăng nhập hết hạn.", 401);
  }
  if (response.status >= 400) throw new ApiError(json.loi || "Lỗi " + response.status, response.status);
  return json as T;
}

/** PDF/Word/Excel are sent raw; the file name travels in the URL. */
export async function uploadRaw(url: string, fileName: string, file: File): Promise<void> {
  const response = await http.post(url, file, { params: { name: fileName }, headers: { "Content-Type": file.type || "application/octet-stream" } });
  if (response.status >= 400) throw new ApiError(fileName + ": " + (response.data?.loi || response.status), response.status);
}
