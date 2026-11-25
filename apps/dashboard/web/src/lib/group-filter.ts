/** Bỏ dấu tiếng Việt (đ→d) và thường hoá, để lọc "da nang" khớp "Đà Nẵng". */
export function foldVi(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/gi, "d").toLowerCase();
}

export function filterGroups<T extends { name: string }>(groups: T[], query: string): T[] {
  const q = foldVi(query).trim();
  return q ? groups.filter((g) => foldVi(g.name).includes(q)) : groups;
}

/** Bốc ngẫu nhiên tối đa n phần tử khác nhau (Fisher–Yates một phần); không sửa mảng gốc. */
export function pickRandom<T>(items: T[], n: number, rand: () => number = Math.random): T[] {
  const pool = [...items];
  const count = Math.min(Math.max(0, n), pool.length);
  for (let i = 0; i < count; i++) {
    const j = i + Math.floor(rand() * (pool.length - i));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, count);
}
