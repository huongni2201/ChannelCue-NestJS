// HTTP client: one place that knows how requests fail and when the session has expired.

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

export async function request<T>(url: string, { body, ignoreUnauthorized }: RequestOptions = {}): Promise<T> {
  const response = await fetch(url, body === undefined ? {} : {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const json = await response.json().catch(() => ({}));
  if (response.status === 401 && !ignoreUnauthorized) {
    onSessionExpired();
    throw new ApiError("Phiên đăng nhập hết hạn.", 401);
  }
  if (!response.ok) throw new ApiError(json.loi || "Lỗi " + response.status, response.status);
  return json as T;
}

/** PDF/Word/Excel are sent raw; the file name travels in the URL. */
export async function uploadRaw(url: string, fileName: string, file: File): Promise<void> {
  const response = await fetch(`${url}?name=${encodeURIComponent(fileName)}`, { method: "POST", body: file });
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(fileName + ": " + (json.loi || response.status), response.status);
}
