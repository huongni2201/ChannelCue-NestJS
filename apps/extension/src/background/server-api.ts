import { getSettings } from "./settings.ts";

export async function api(method: string, path: string, body?: unknown) {
  const { serverUrl } = await getSettings();
  const res = await fetch(`${serverUrl}${path}`, {
    method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }
  if (!res.ok) throw new Error(data.error || `dashboard HTTP ${res.status}`);
  return data;
}

export async function checkDashboard() {
  const info = await api("GET", "/api/extension/info");
  if (info.name !== "ChannelCue") throw new Error("Địa chỉ này không phải dashboard ChannelCue.");
  return info;
}
