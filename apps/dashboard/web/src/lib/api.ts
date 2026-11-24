type Method = "GET" | "POST" | "PATCH" | "DELETE";

/** JSON API call. Throws Error(message) with the server's `error` field, or "HTTP <status>". */
export async function api<T = any>(method: Method, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data: any;
  try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text }; }
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data as T;
}
