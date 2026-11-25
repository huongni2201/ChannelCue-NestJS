// Đọc các CSV xuất từ TikTok Studio → ParsedBundle. Thuần hàm, không IO.
// Tên file và tên cột luôn tiếng Anh (kể cả tài khoản để Tiếng Việt); chỉ ô ngày bị dịch.

export type ParsedBundle = {
  daily: { day: string; metric: string; value: number }[];
  posts: { id: string; title: string; url: string; postedOn: string; views: number; likes: number; comments: number; shares: number; takenOn: string }[];
  breakdown: { takenOn: string; kind: "gender" | "territory" | "active_hour"; key: string; value: number }[];
  warnings: string[];
};

/** CSV theo RFC 4180: bỏ BOM, hỗ trợ ngoặc kép, `""`, xuống dòng trong ô, \r\n lẫn \n. */
export function parseCsv(text: string): string[][] {
  const s = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(cell); cell = ""; rows.push(row); row = [];
    } else cell += c;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

const EN_MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
// Đã thấy thật: Chín, Mười, Mười Một. Các tên còn lại theo cách viết chuẩn.
const VI_MONTHS = ["một", "hai", "ba", "tư", "năm", "sáu", "bảy", "tám", "chín", "mười", "mười một", "mười hai"];

const pad = (n: number) => String(n).padStart(2, "0");
const isoOf = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
/** Ngày theo giờ máy (không qua UTC, để 0h không bị lệch ngày). */
const isoOfDate = (d: Date) => isoOf(d.getFullYear(), d.getMonth() + 1, d.getDate());

/** "November 25" / "25 tháng Mười Một" → "2026-11-25". Năm suy theo ngày xuất: ngày đứng sau ngày xuất hơn 2 ngày thì là năm trước. */
export function parseDateCell(cell: string, exportedOn: Date): string {
  const text = String(cell ?? "").trim();
  let month = 0;
  let day = 0;
  const vi = /^(\d{1,2}) tháng (.+)$/i.exec(text);
  const en = /^([A-Za-z]+)\.? (\d{1,2})$/.exec(text);
  if (vi) {
    day = Number(vi[1]);
    month = VI_MONTHS.indexOf(vi[2].trim().toLowerCase()) + 1;   // so khớp nguyên tên nên "Mười" không nuốt "Mười Một"
  } else if (en) {
    day = Number(en[2]);
    const name = en[1].toLowerCase();
    month = EN_MONTHS.findIndex((m) => m === name || (name.length === 3 && m.startsWith(name))) + 1;
  }
  if (!month || day < 1 || day > 31) throw new Error(`Không đọc được ngày: ${text}`);
  // Chọn năm gần nhất không đi quá ngày xuất quá 2 ngày (đồng hồ máy có thể chậm hơn ngày của TikTok, hoặc một lần chạy vắt qua nửa đêm).
  const y = exportedOn.getFullYear();
  const limit = new Date(y, exportedOn.getMonth(), exportedOn.getDate() + 2).getTime();
  const year = [y + 1, y, y - 1].find((yy) => new Date(yy, month - 1, day).getTime() <= limit) ?? y - 1;
  return isoOf(year, month, day);
}

/** `undefined`, `--`, rỗng → null (không phải 0). Chữ khác ngoài số → lỗi. */
function num(cell: string): number | null {
  const t = String(cell ?? "").trim();
  if (t === "" || t === "undefined" || t === "--") return null;
  const v = Number(t.replace(/,/g, ""));
  if (!Number.isFinite(v)) throw new Error(`Giá trị không phải số: ${t}`);
  return v;
}

const HEADERS: Record<string, string[]> = {
  "Overview.csv": ["Date", "Video Views", "Profile Views", "Likes", "Comments", "Shares"],
  "Content.csv": ["Time", "Video title", "Video link", "Post time", "Total likes", "Total comments", "Total shares", "Total views"],
  "Viewers.csv": ["Date", "Total Viewers", "New Viewers", "Returning Viewers"],
  "FollowerHistory.csv": ["Date", "Followers", "Difference in followers from previous day"],
  "FollowerActivity.csv": ["Date", "Hour", "Active followers"],
  "FollowerGender.csv": ["Gender", "Distribution"],
  "FollowerTopTerritories.csv": ["Top territories", "Distribution"],
};
const DAILY_METRICS: Record<string, string[]> = {
  "Overview.csv": ["views", "profile_views", "likes", "comments", "shares"],
  "Viewers.csv": ["viewers", "new_viewers", "returning_viewers"],
  "FollowerHistory.csv": ["followers", "followers_delta"],
};

export function parseTikTokFiles(files: { name: string; data: Buffer }[], exportedOn: Date): ParsedBundle {
  const out: ParsedBundle = { daily: [], posts: [], breakdown: [], warnings: [] };
  const takenOn = isoOfDate(exportedOn);

  for (const file of files) {
    const name = file.name.split("/").pop()!;
    const expected = HEADERS[name];
    if (!expected) { out.warnings.push(`Bỏ qua file lạ: ${file.name}`); continue; }

    const [header = [], ...body] = parseCsv(file.data.toString("utf8"));
    if (header.map((h) => h.trim()).join("\u0000") !== expected.join("\u0000")) {
      throw new Error(`Cột lạ trong ${name}: ${header.join(",")}`);
    }
    const rows = body.filter((r) => !(r.length === 1 && r[0] === ""));
    rows.forEach((r, i) => { if (r.length < expected.length) throw new Error(`Dòng ${i + 2} của ${name} thiếu cột`); });

    if (DAILY_METRICS[name]) {
      for (const r of rows) {
        const day = parseDateCell(r[0], exportedOn);
        DAILY_METRICS[name].forEach((metric, k) => {
          const value = num(r[k + 1]);
          if (value !== null) out.daily.push({ day, metric, value });
        });
      }
    } else if (name === "Content.csv") {
      for (const r of rows) {
        const id = /\/video\/(\d+)/.exec(r[2])?.[1];
        if (!id) { out.warnings.push(`Bỏ qua dòng không có mã video: ${r[2]}`); continue; }
        out.posts.push({
          id, title: r[1], url: r[2], postedOn: parseDateCell(r[3], exportedOn), takenOn: parseDateCell(r[0], exportedOn),
          likes: num(r[4]) ?? 0, comments: num(r[5]) ?? 0, shares: num(r[6]) ?? 0, views: num(r[7]) ?? 0,
        });
      }
    } else if (name === "FollowerActivity.csv") {
      for (const r of rows) {
        const hour = num(r[1]);
        const value = num(r[2]);
        if (hour === null || value === null) continue;
        out.breakdown.push({ takenOn, kind: "active_hour", key: `${parseDateCell(r[0], exportedOn)}:${pad(hour)}`, value });
      }
    } else {
      const kind = name === "FollowerGender.csv" ? "gender" : "territory";
      for (const r of rows) {
        const value = num(r[1]);
        if (value !== null) out.breakdown.push({ takenOn, kind, key: r[0], value });
      }
    }
  }
  return out;
}

/** Phải có đủ cả 7 CSV. Thiếu hoặc bị đổi tên thì báo lỗi rõ ràng (không retry), để không ghi "thành công" khi số liệu đã đứng yên. */
export function assertComplete(files: { name: string }[]): void {
  const have = new Set(files.map((f) => f.name.split("/").pop()));
  const missing = Object.keys(HEADERS).filter((name) => !have.has(name));
  if (missing.length) {
    throw Object.assign(new Error(`TikTok không trả đủ file: thiếu ${missing.length} file (${missing.join(", ")}). Có thể TikTok đã đổi tên file.`), { retryable: false });
  }
}
