import axios from "axios";

// Outbound HTTP client shared by channels and domain code. Behaves like fetch: a non-2xx status does not throw
// (callers read `.status` / the JSON error body); network errors and timeouts still throw.
// `timeout` is an idle-socket timeout, not a total deadline. A body that is not JSON comes back as a string.
// Every request has the default; callers that need longer pass their own.
export const http = axios.create({ validateStatus: () => true, headers: { common: { Accept: "*/*" } },
  timeout: 30_000, timeoutErrorMessage: "Hết giờ chờ phản hồi, không rõ bên kia đã nhận hay chưa" });

/** Hết giờ: request có thể đã tới nơi, nên không được tự gửi lại. */
export const isTimeout = (e: unknown) => (e as { code?: unknown } | null)?.code === "ECONNABORTED";

/** JSON body of a response, or {} when the server sent something else (HTML error page, empty body). */
export const jsonBody = (r: { data: unknown }): any => (r.data && typeof r.data === "object" ? r.data : {});
