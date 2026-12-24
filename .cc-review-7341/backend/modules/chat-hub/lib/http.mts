import axios from "axios";

// Outbound HTTP client shared by channels and domain code. Behaves like fetch: a non-2xx status does not throw
// (callers read `.status` / the JSON error body); network errors and timeouts still throw.
// `timeout` is an idle-socket timeout, not a total deadline. A body that is not JSON comes back as a string.
export const http = axios.create({ validateStatus: () => true, headers: { common: { Accept: "*/*" } } });

/** JSON body of a response, or {} when the server sent something else (HTML error page, empty body). */
export const jsonBody = (r: { data: unknown }): any => (r.data && typeof r.data === "object" ? r.data : {});
