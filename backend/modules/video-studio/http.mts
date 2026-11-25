import axios from 'axios';

// Shared outbound HTTP client. Like fetch, a non-2xx status does not throw (callers read `.status`);
// network errors and timeouts still throw. `timeout` is an idle-socket timeout, not a total deadline.
export const api = axios.create({ validateStatus: () => true });
