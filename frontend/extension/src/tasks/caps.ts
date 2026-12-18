/** Hạn mức an toàn mỗi ngày — giống thang của FBAIMKT để không bị FB gắn cờ. */
export const DAILY_CAPS = {
  readPosts: 1200,
  readComments: 600,
  bumps: 30,
  groupJoins: 10,
};

const CAP_LABELS: Record<string, string> = {
  readPosts: "Đọc bài",
  readComments: "Đọc bình luận",
  bumps: "Đẩy bài",
  groupJoins: "Vào nhóm",
};

export function todayKey(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export async function getCaps() {
  const stored: any = await chrome.storage.local.get("caps");
  const caps = stored.caps || {};
  if (caps.date !== todayKey()) {
    return { date: todayKey(), readPosts: 0, readComments: 0, bumps: 0, groupJoins: 0 };
  }
  return { date: caps.date, readPosts: 0, readComments: 0, bumps: 0, groupJoins: 0, ...caps };
}

export async function bumpUsage(field: keyof typeof DAILY_CAPS, amount = 1) {
  const caps = await getCaps();
  caps[field] = (caps[field] || 0) + amount;
  await chrome.storage.local.set({ caps });
  return caps;
}

export async function capStatus() {
  const caps = await getCaps();
  const out = { date: caps.date, fields: [] as {field: string; label: string; used: number; limit: number; left: number}[] };
  for (const [field, limit] of Object.entries(DAILY_CAPS)) {
    const used = caps[field] || 0;
    out.fields.push({ field, label: CAP_LABELS[field], used, limit, left: Math.max(0, limit - used) });
  }
  return out;
}

export async function assertCap(field: keyof typeof DAILY_CAPS, amount = 1) {
  const caps = await getCaps();
  const used = caps[field] || 0;
  const limit = DAILY_CAPS[field];
  if (used + amount > limit) {
    throw new Error(
      `Đã chạm hạn mức an toàn hôm nay: ${CAP_LABELS[field]} ${used}/${limit}. Mai làm tiếp để tránh bị Facebook gắn cờ.`
    );
  }
  return { used, limit };
}
