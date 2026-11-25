export const DEFAULT_SETTINGS = {
  serverUrl: "http://127.0.0.1:8788",
  autoSyncOnNavigate: false,
  lastSyncAt: null,
  // Săn khách tự động
  autoScan: {
    enabled: false,
    groups: [], // ["177509761233313"]
    keywords: [],
    maxPosts: 30,
    scrollRounds: 3,
    requirePhone: false,
    everyMinutes: 30,
  },
  defaultBumpMessage: "ủng hộ bài viết ạ",
};

export async function getSettings() {
  const stored: any = await chrome.storage.local.get("settings");
  return { ...DEFAULT_SETTINGS, ...(stored.settings || {}) };
}

export async function setSettings(patch: Record<string, unknown>) {
  const current = await getSettings();
  const next = { ...current, ...patch };
  await chrome.storage.local.set({ settings: next });
  return next;
}
