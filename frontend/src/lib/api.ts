import axios, { AxiosError } from "axios";

type Method = "GET" | "POST" | "PATCH" | "DELETE";

const http = axios.create({
  // The server answers errors with `{ error }`; keep non-2xx bodies readable instead of axios' default throw text.
  transformResponse: [(raw) => { if (typeof raw !== "string" || !raw) return {}; try { return JSON.parse(raw); } catch { return { raw }; } }],
});

/** JSON API call. Throws Error(message) with the server's `error` field, or "HTTP <status>". */
export async function api<T = any>(method: Method, path: string, body?: unknown): Promise<T> {
  try {
    return (await http.request<T>({ method, url: path, data: body || undefined })).data;
  } catch (e) {
    if (e instanceof AxiosError && e.response) throw new Error(e.response.data?.error || `HTTP ${e.response.status}`);
    throw e;
  }
}

/** Same-origin binary download (media attachments). */
export const apiBlob = async (url: string): Promise<Blob> => (await axios.get<Blob>(url, { responseType: "blob" })).data;
