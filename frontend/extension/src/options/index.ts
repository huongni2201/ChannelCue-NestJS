import { PLATFORMS } from "../platforms/registry.ts";

const $ = (s: string) => document.querySelector<HTMLInputElement>(s)!;
const DEFAULTS = { serverUrl: "http://127.0.0.1:8788" };

async function getSettings() {
  const { settings } = (await chrome.storage.local.get("settings")) as any;
  return { ...DEFAULTS, ...(settings || {}) };
}

async function setStatus(text: string, kind = "") {
  const el = $("#status");
  el.textContent = text;
  el.className = `status ${kind}`;
}

async function init() {
  const settings = await getSettings();
  $("#server-url").value = settings.serverUrl;
  setStatus(`Đang dùng ${settings.serverUrl}`);
}

$("#btn-save").onclick = async () => {
  let url = $("#server-url").value.trim();
  if (!/^https?:\/\//.test(url)) url = `http://${url}`;
  url = url.replace(/\/+$/, "");
  const { settings } = (await chrome.storage.local.get("settings")) as any;
  await chrome.storage.local.set({ settings: { ...(settings || {}), serverUrl: url } });
  $("#server-url").value = url;
  setStatus(`Đã lưu ${url}`, "ok");
};

$("#btn-test").onclick = async () => {
  setStatus("Đang kiểm tra…");
  try {
    const result = await chrome.runtime.sendMessage({ type: "PING_DASHBOARD" });
    if (!result?.ok) throw new Error(result?.error || "Tiện ích không phản hồi");
    setStatus(`Đã kết nối ${result.info.name} tại ${result.settings.serverUrl}`, "ok");
  } catch (err) {
    setStatus(`Không kết nối được: ${(err instanceof Error ? err.message : String(err))} — chạy "npm start" trong thư mục app.`, "err");
  }
};

$("#btn-open").onclick = async () => {
  const settings = await getSettings();
  await chrome.tabs.create({ url: settings.serverUrl });
};

function renderCookieTable() {
  const rows = Object.values(PLATFORMS).map((p) => {
    const cookies = p.required.map((c) => `<code>${c}</code>`).join(", ");
    return `<tr><td>${p.label}</td><td>${cookies} — domain <code>${p.cookieDomain}</code></td></tr>`;
  });
  $("#cookie-table").innerHTML = rows.join("");
}

renderCookieTable();
init();
export {};
