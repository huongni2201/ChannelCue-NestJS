import axios from "axios";

// Shared outbound HTTP client. Behaves like fetch: it never throws on a non-2xx status (callers read `.status`);
// network errors and timeouts still throw. Accept is "any" as fetch sent, so scraped sites answer the same way.
// `timeout` is an idle-socket timeout, not a total deadline.
export const http = axios.create({ validateStatus: () => true, headers: { common: { Accept: "*/*" } } });
