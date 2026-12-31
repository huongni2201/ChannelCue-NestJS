// Bảng giá tour (chữ do tools/tour-xlsx-to-txt.mjs xuất): lọc tour theo câu khách hỏi, soát giá và ngày trong bài viết.
import { moneyIn } from "../../../../shared/money.js";
import { foldText } from "../lib/text.mjs";

/** `dates` dạng 2027-02-06. `places`, `tags` đã bỏ dấu, để so với câu hỏi và bài viết. */
interface Tour { season: string; title: string; price: number; dates: string[]; places: string[]; tags: string[] }

const MAX_LIST_CHARS = 2000;
const CHEAPEST_COUNT = 5;
const MIN_POST_PRICE = 10_000;   // dưới mức này là số khác: "hơn 1.000 khách", "quay 4K"
const NOT_PRICE = /https?:\/\/\S+|(?:\+84|(?<!\d)0)[\s.]?\d{2,3}(?:[\s.]?\d{3}){2}(?!\d)/g;   // link và số điện thoại
const TOUR_LINE = /^(?:([^:]+): )?([^:]+): (.*?)(?:khởi hành ([^,]+), )?giá ([\d.]+)đ\/khách(.*)$/;
const DATE = /(?<![\d/.,])((?:\d{1,2}\s*(?:[,;&+]|và)\s*)*)(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?(?![\d/])(?!\s*sao)/g;

const plain = (s: string) => foldText(s).replace(/[^a-z0-9]+/g, " ").trim();
const squash = (s: string) => s.replaceAll(" ", "");
const vnd = (n: number) => `${n.toLocaleString("vi-VN")}đ`;
const isoToday = (now: Date) => now.toLocaleDateString("sv-SE", { timeZone: "Asia/Ho_Chi_Minh" });
const showDate = (iso: string) => iso.split("-").reverse().join("/");
const shortDate = (iso: string) => showDate(iso).slice(0, 5);
/** Tên dài so cả dạng viết liền: "shangri-la", "#binhbien". Tên ngắn thì không, kẻo dính vào chữ khác. */
const mentions = (text: string, name: string) => ` ${text} `.includes(` ${name} `) || (squash(name).length >= 6 && squash(text).includes(squash(name)));

/** Ngày ghi trong câu, kể cả "05, 12/01". `year` rỗng khi câu không ghi năm. */
function datesIn(text: string): { md: string; year: string }[] {
  const valid = (d: number, m: number) => d >= 1 && d <= 31 && m >= 1 && m <= 12;
  return [...text.replace(/https?:\/\/\S+/g, " ").replace(/24\/7/g, " ").matchAll(DATE)].flatMap(([, listed, last, month, year = ""]) =>
    [...(listed.match(/\d+/g) ?? []), last].filter((d) => valid(Number(d), Number(month)))
      .map((d) => ({ md: `${month.padStart(2, "0")}-${d.padStart(2, "0")}`, year })));
}
const onDate = (iso: string, { md, year }: { md: string; year: string }) => iso.endsWith(md) && iso.startsWith(year);

function readTours(table: string): Tour[] {
  return table.split("\n").flatMap((line) => {
    const m = TOUR_LINE.exec(line.trim());
    if (!m) return [];
    const [, season = "", title, before, dates = "", price, after] = m;
    const from = plain(/đón ([^,]+)/.exec(before)?.[1] ?? "");
    const destination = /điểm đến ([^,]+)/.exec(after)?.[1] ?? "";
    const names = (s: string) => s.split(/\s+[–-]\s+|,/).map(plain).filter((p) => p && p !== from);
    return [{
      season, title, price: Number(price.replaceAll(".", "")),
      dates: datesIn(dates).map(({ md, year }) => `${year}-${md}`),
      places: [...new Set([...names(title.replace(/\([^)]*\)/g, " ").replace(/\d+N\d+Đ/, " ")), ...names(destination)])],
      tags: [...title.matchAll(/\(([^)]*)\)/g)].flatMap(([, tag]) => names(tag)),
    }];
  });
}

/** Lọc theo số tiền khách nêu: dưới, trên, từ–đến, hoặc khoảng chừng (lệch 20%). */
function priceFilter(question: string): ((price: number) => boolean) | undefined {
  const q = question.replace(/(\d+(?:[.,]\d+)?)\s*(?:-|den|toi)\s*(\d+(?:[.,]\d+)?)\s*tr/, "$1tr den $2tr");
  const [a, b] = moneyIn(q);
  if (!a) return undefined;
  if (b) return (p) => p >= Math.min(a.value, b.value) && p <= Math.max(a.value, b.value);
  if (/(?:duoi|khong qua|toi da|it hon|chua (?:den|toi))\s*$/.test(a.before) || /^\s*(?:tro xuong|do lai)/.test(a.after)) return (p) => p <= a.value;
  if (/(?:tren|hon)\s*$/.test(a.before) || /^\s*tro len/.test(a.after)) return (p) => p >= a.value;
  return (p) => Math.abs(p - a.value) <= a.value * 0.2;
}

function seasonFilter(q: string, tours: Tour[]): ((season: string) => boolean) | undefined {
  const start = /\btet (?:am|nguyen dan|ta|co truyen)\b|\bm[uo]ng \d{1,2}\b/.test(q) ? "tet am" : /\btet (?:duong|tay)\b|\bnam moi\b/.test(q) ? "tet duong" : /\btet\b/.test(q) ? "tet" : "";
  if (start) return (s) => plain(s).startsWith(start);
  // Dịp khác chủ tự đặt trong bảng ("Hè 2027"). Nhóm theo tháng thì lọc bằng ngày đi.
  const named = [...new Set(tours.map((t) => plain(t.season).replace(/ \d{4}$/, "")))].filter((s) => s && !s.startsWith("thang ") && mentions(q, s));
  return named.length ? (s) => named.some((n) => plain(s).startsWith(n)) : undefined;
}

/** Các tour khớp câu hỏi, đã bỏ ngày đi trong quá khứ. null = câu không hỏi về tour hoặc không tour nào khớp. */
export function tourPassage(question: string, table: string, now = new Date()): string | null {
  const today = isoToday(now);
  const tours = readTours(table).map((t) => ({ ...t, upcoming: t.dates.filter((d) => d >= today) })).filter((t) => t.upcoming.length || !t.dates.length);
  if (!tours.length) return null;
  const folded = foldText(question).replace(/(\d)\s*(?:trieu|cu)\b/g, "$1tr").replace(/(\d)\s*(?:nghin|ngan)\b/g, "$1k");
  const q = plain(folded);

  // "Đại lý" bán hàng trùng tên thành phố Đại Lý.
  const asksAgency = /\b(?:lam|mo|tuyen|dang ky|chiet khau|gia|chinh sach) dai ly\b|\bdai ly (?:tour|du lich|ban)\b/.test(q);
  const places = [...new Set(tours.flatMap((t) => t.places))].filter((p) => mentions(q, p) && !(asksAgency && p === "dai ly"));
  const tags = [...new Set(tours.flatMap((t) => t.tags))].filter((p) => mentions(q, p));
  const asked = datesIn(folded);
  const month = asked.length ? undefined : /\bthang (\d{1,2})\b/.exec(q)?.[1].padStart(2, "0");
  const inSeason = seasonFilter(q, tours);
  const inBudget = priceFilter(folded);
  const days = /\b(\d) (?:ngay|n)\b|\b(\d)n\d/.exec(q)?.slice(1).find(Boolean);
  const cheapest = /\bre (?:nhat|hon)\b|\bgia re\b|\bthap nhat\b/.test(q), dearest = /\b(?:dat|cao|cao cap) nhat\b/.test(q);
  const listing = /\btour (?:nao|gi)\b|\b(?:nhung|cac|may|co|danh sach|bao nhieu) tour\b|\bbang gia\b|\blich (?:khoi hanh|tour)\b/.test(q);

  const timed = asked.length || month || inSeason;
  if (!/\b(?:tour|chuyen|khoi hanh)\b/.test(q) && !places.length && !(timed && /\bdi\b/.test(q))) return null;
  const filtered = places.length || tags.length || timed || inBudget || days || cheapest || dearest;
  if (!filtered && !listing) return null;

  const names = [...places, ...tags];
  const hasName = (t: Tour, name: string) => t.places.includes(name) || t.tags.includes(name);
  const every = tours.filter((t) => names.every((n) => hasName(t, n)));
  const matched = (every.length ? every : tours.filter((t) => names.some((n) => hasName(t, n))))
    .map((t) => ({ ...t, upcoming: t.upcoming.filter((d) => (!asked.length || asked.some((a) => onDate(d, a))) && (!month || d.slice(5, 7) === month)) }))
    .filter((t) => (t.upcoming.length || !(asked.length || month)) && (!inSeason || inSeason(t.season)) && (!inBudget || inBudget(t.price)) && (!days || new RegExp(`(?<!\\d)${days}N`).test(t.title)))
    .sort((a, b) => dearest ? b.price - a.price : a.price - b.price);
  // Hỏi chung "có tour nào": mỗi tour một dòng, giá thấp nhất.
  const rows = filtered ? matched : matched.filter((t, i) => matched.findIndex((other) => other.title === t.title) === i);
  if (!rows.length) return null;

  const lines: string[] = [];
  let size = 0;
  for (const t of rows.slice(0, cheapest || dearest ? CHEAPEST_COUNT : rows.length)) {
    const line = `- ${t.season ? `${t.season}: ` : ""}${t.title}: ${t.upcoming.length ? `khởi hành ${t.upcoming.map(showDate).join("; ")}, ` : ""}giá ${vnd(t.price)}/khách`;
    if (size + line.length > MAX_LIST_CHARS) break;
    lines.push(line);
    size += line.length;
  }
  const left = rows.length - lines.length;
  return [
    `Tour khớp câu hỏi, lọc từ bảng giá, chỉ gồm ngày đi từ hôm nay ${showDate(today)}, xếp ${dearest ? "từ đắt đến rẻ" : "từ rẻ đến đắt"}${filtered ? "" : ", mỗi tour lấy giá thấp nhất"}:`,
    ...lines,
    ...(left ? [`Còn ${left} tour khác khớp mà chưa liệt kê.`] : []),
  ].join("\n");
}

/**
 * Giá hoặc ngày đi trong bài không khớp bảng giá ("" = không thấy sai, hoặc bài không nói về tour).
 * `facts`: chữ khác được phép làm căn cứ cho số tiền, ví dụ mức cọc trong hồ sơ shop.
 */
// shortcut: không bắt được giá viết bằng chữ và ngày âm ("mùng 1"); thêm khi bài thật hay viết kiểu đó.
export function tourPostProblem(post: string, table: string, facts = "", now = new Date()): string {
  const tours = readTours(table);
  const text = plain(post);
  const named = tours.filter((t) => t.places.some((p) => mentions(text, p)));
  if (!tours.length || (!named.length && !text.includes("tour"))) return "";
  const pool = named.length ? named : tours;
  const where = named.length ? "của tour nhắc trong bài" : "trong bảng giá";

  const tourPrices = new Set(tours.map((t) => t.price));
  const other = new Set(moneyIn(`${table}\n${facts}`).map((m) => m.value).filter((v) => !tourPrices.has(v)));
  const factPrices = new Set(moneyIn(facts).map((m) => m.value));
  const money = moneyIn(post.replace(NOT_PRICE, " ")).filter((m) => m.value >= MIN_POST_PRICE);
  const backed = ({ value, before }: (typeof money)[number]) => other.has(value) || factPrices.has(value) || pool.some((t) => t.price === value)
    || (/(?:dưới|chưa (?:đến|tới))\s*$/i.test(before) && pool.some((t) => t.price < value));
  const problems = [...new Set(money.filter((m) => !backed(m)).map((m) => `giá ${vnd(m.value)} không phải giá ${where}`))];

  const written = new Set(money.map((m) => m.value).filter((v) => pool.some((t) => t.price === v)));
  const fromPrice = money.some((m) => /từ\s*$/i.test(m.before));
  const today = isoToday(now);
  for (const asked of new Map(datesIn(post).map((d) => [d.md + d.year, d])).values()) {
    const going = pool.flatMap((t) => t.dates.filter((d) => onDate(d, asked)).map((date) => ({ date, price: t.price })));
    const label = `ngày ${shortDate(asked.md)}`;
    const upcoming = going.filter((g) => g.date >= today);
    if (!going.length) problems.push(`${label} không phải ngày khởi hành ${where}`);
    else if (!upcoming.length) problems.push(`${label} đã qua`);
    else if (written.size && !fromPrice && !upcoming.some((g) => written.has(g.price)))
      problems.push(`${label} có giá ${[...new Set(upcoming.map((g) => vnd(g.price)))].join(" hoặc ")}, khác giá trong bài`);
  }
  return problems.length ? `Lệch bảng giá tour: ${problems.join("; ")}.` : "";
}
