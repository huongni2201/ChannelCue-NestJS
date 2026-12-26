import { getDb, saveDb } from "../../../infrastructure/store.js";

export type DraftOptions = { rng?: () => number; template?: string; intent?: string; context?: { page?: string } };

/* --------------------------------- cấu hình -------------------------------- */

export const DM_LIMITS = { hourly: 12, daily: 40, perRun: 10 };

export const MAX_ITEMS = 5000;

export const MAX_LEN = 600;

/**
 * Mẫu tin mặc định. Cú pháp spin: {a|b|c} chọn ngẫu nhiên, {{bien}} thay biến.
 * Biến có sẵn: author, phone, group, snippet, keyword, page.
 */
/* ------------------------- phân loại ý định bài viết ------------------------ */

/**
 * Bài viết trong nhóm rất khác nhau: người thì cần mua, người thì đang bán,
 * người thì tuyển người, người thì khoe sản phẩm. Nếu dùng một mẫu chung thì
 * tin nhắn sẽ nói sai ý người ta (vd bài "tìm nhà đầu tư" mà mình chào "bên em
 * có sẵn hàng"). Hàm dưới đây đoán ý định để chọn mẫu cho khớp.
 *
 * Chỉ dùng từ khoá tiếng Việt đơn giản — cố ý KHÔNG gọi AI, để soạn tin vẫn
 * chạy được khi chưa có khoá API.
 */
export const INTENT_SIGNS = {
  // người đang CẦN MUA / tìm hàng
  buy: [
    "cần mua", "muốn mua", "tìm mua", "đang tìm mua", "ai bán", "chỗ nào bán",
    "cần tìm chỗ", "báo giá giúp", "xin giá", "hỏi giá", "cần nhập hàng",
    "tìm nguồn hàng", "cần lấy hàng", "đặt hàng", "cần đặt", "mua sỉ",
    "cần hàng", "tìm hàng", "ai có hàng", "cần tìm hàng",
  ],
  // người đang BÁN / chào hàng
  sell: [
    "bán buôn", "bán sỉ", "bán lẻ", "nhận làm", "nhận đặt", "có sẵn hàng",
    "sỉ giá tận gốc", "tổng kho", "xưởng may", "xưởng sản xuất", "thanh lý",
    "chốt đơn", "giá sỉ", "bán hàng", "cửa hàng mình", "shop mình",
    // Người bán hay chào mời kiểu: "ai cần thì ib em", "bảo hành đầy đủ"…
    "ai cần", "ai có nhu cầu", "ib em", "inbox em", "nhắn em", "liên hệ em",
    "bảo hành", "uy tín", "ship cod", "freeship", "sll", "hàng có sẵn",
    "giá tốt", "giá rẻ", "khuyến mãi", "combo",
  ],
  // người đang TUYỂN NGƯỜI
  hire: [
    "tuyển dụng", "cần tuyển", "tuyển nhân viên", "tuyển ctv", "tuyển cộng tác viên",
    "tìm người làm", "cần người làm", "việc làm", "ứng tuyển", "hiring",
    "tuyển gấp", "cần tìm nhân sự",
    // tín hiệu mạnh của bài tuyển dụng
    "ctv", "cộng tác viên", "lương cứng", "lương cơ bản", "thu nhập",
    "mô tả công việc", "yêu cầu công việc", "số lượng tuyển", "làm full time",
    "làm part time", "fulltime", "parttime",
  ],
  // người đang TÌM VIỆC
  job: ["tìm việc", "cần việc", "xin việc", "đang tìm việc", "tìm việc làm thêm", "cần tìm việc"],
  // người đang GỌI VỐN / tìm đối tác
  invest: [
    "gọi vốn", "nhà đầu tư", "tìm nhà đầu tư", "kêu gọi đầu tư", "hợp tác kinh doanh",
    "tìm đối tác", "cần hợp tác", "cofounder", "co-founder", "cùng làm dự án",
  ],
  // người đang CHIA SẺ sản phẩm/bài viết của mình (khoe, giới thiệu, mời dùng thử)
  share: [
    "chia sẻ", "mình đang phát triển", "em đang phát triển", "mời mọi người",
    "mời anh em", "dùng thử", "người dùng thử", "nhận góp ý", "lần đầu ra mắt",
    "khoá học", "khóa học", "hướng dẫn", "kinh nghiệm",
  ],
  // người đang HỎI / nhờ tư vấn
  ask: [
    "ai rành", "ai biết", "ai giúp", "cho em hỏi", "cho mình hỏi", "nhờ mọi người",
    "nhờ anh em", "có ai biết", "tư vấn giúp", "hỏi kinh nghiệm",
  ],
  // người đang QUẢNG CÁO sản phẩm/dịch vụ của mình
  promote: [
    "ra mắt", "sản phẩm mới", "dịch vụ mới", "khuyến mãi", "giảm giá",
    "website", "ứng dụng", "app của", "fanpage", "đăng ký dùng thử",
  ],
};

/**
 * Đoán ý định chính của bài viết. Trả về { intent, score, matched }.
 * Điểm = số cụm khớp (cụm dài được ưu tiên hơn vì đã bao gồm cụm ngắn).
 */
export function detectIntent(text: string) {
  const t = ` ${String(text || "").toLowerCase().replace(/\s+/g, " ")} `;
  let best = { intent: "other", score: 0, matched: [] as string[] };
  for (const [intent, phrases] of Object.entries(INTENT_SIGNS)) {
    const matched = phrases.filter((p) => t.includes(` ${p}`));
    // Cụm dài đáng tin hơn: cộng thêm độ dài làm trọng số nhẹ.
    const score = matched.reduce((n, p) => n + 1 + p.split(" ").length * 0.25, 0);
    if (score > best.score) best = { intent, score, matched };
  }
  return best;
}

/* --------------------------------- mẫu tin -------------------------------- */

/*
 * Nguyên tắc viết mẫu:
 *  - Tên khách chỉ xuất hiện MỘT lần (lặp tên đọc rất máy móc).
 *  - Không khẳng định điều mình không biết: câu giữa đổi theo ý định bài viết.
 *  - Không hứa giá/số lượng cụ thể — chỉ mời trao đổi.
 *  - Mỗi mẫu đủ ngắn để đọc hết trên điện thoại (dưới ~250 ký tự).
 */

/** Mẫu dùng khi KHÔNG đoán được ý định, hoặc ý định không có mẫu riêng. */
export const DEFAULT_TEMPLATES = [
  "{Chào|Hi|Alo} {{author|bạn}} ạ, em {đọc|thấy} bài {viết|đăng}{#if group} trong nhóm {{group}}{/if}. " +
    "{Bên em|Bên mình} {có|đang có} {mặt hàng|sản phẩm} {liên quan|hợp} nhu cầu, " +
    "em {gửi|share} {báo giá|thông tin} {ngay|liền} ạ.",
  "{Dạ|Vâng|Chào} {{author|bạn}}, em {thấy|đọc} bài của {bạn|mình}{#if group} ở nhóm {{group}}{/if}. " +
    "Em {đang|đang} {làm|bán} {mảng|nhóm hàng} {này|tương tự}, " +
    "{gửi|share} {báo giá|thông tin} {được không|nhé} ạ?",
];

/** Mẫu riêng cho từng ý định — chọn câu giữa cho khớp với bài viết. */
export const INTENT_TEMPLATES: Record<string, string[]> = {
  // Bài đang cần mua -> chào như người bán, xác nhận đúng nhu cầu
  buy: [
    "{Chào|Hi|Alo} {{author|bạn}} ạ, em {thấy|đọc} bài {cần|đang tìm} mua{#if group} trong nhóm {{group}}{/if}. " +
      "{Bên em|Bên mình} {có sẵn|đang có} {hàng|sản phẩm} {đúng|hợp} nhu cầu — " +
      "em {gửi|share} báo giá {luôn|ngay} được không ạ?",
    "Dạ {{author|bạn}}, em {đọc|thấy} bài {tìm mua|cần hàng}{#if group} ở nhóm {{group}}{/if}. " +
      "{Bên em|Bên mình} {có|đang có} {loại|mặt hàng} này, " +
      "{báo|gửi} giá {cho|để} {bạn|mình} {so|tham khảo} {được không|nhé} ạ?",
  ],
  // Bài đang bán -> ngỏ ý làm khách/nhập hàng, không chào ngược
  sell: [
    "{Chào|Hi} {{author|bạn}} ạ, em {đọc|thấy} bài {bạn|mình} {bán|giới thiệu} hàng{#if group} trong nhóm {{group}}{/if}. " +
      "Em đang {tìm|tìm} {nguồn|chỗ} {nhập|cung cấp} {mặt hàng|mảng} này — " +
      "{cho|để} em {hỏi|hỏi} {thêm|thêm} {về|về} {giá sỉ|điều kiện} {được không|nhé} ạ?",
  ],
  // Bài tuyển người -> ngỏ ý ứng tuyển/giới thiệu
  hire: [
    "{Chào|Hi} {{author|bạn}}, em {đọc|thấy} bài {tuyển|tìm người}{#if group} trong nhóm {{group}}{/if}. " +
      "Em {đang|đang} {tìm|tìm} {cơ hội|việc} {này|phù hợp} — " +
      "em {gửi|gửi} {thông tin|hồ sơ} {để|cho} {bạn|mình} {xem|tham khảo} {được không|nhé} ạ?",
  ],
  // Bài tìm việc -> ngỏ ý có việc
  job: [
    "{Chào|Hi} {{author|bạn}} ạ, em {đọc|thấy} bài {tìm việc|ứng tuyển}{#if group} trong nhóm {{group}}{/if}. " +
      "{Bên em|Bên mình} {đang|đang} {cần|tuyển} {người|nhân sự} {vị trí|mảng} này — " +
      "{gửi|share} {thông tin|mô tả} {để|cho} {bạn|mình} {xem|tham khảo} {được không|nhé} ạ?",
  ],
  // Bài gọi vốn / tìm đối tác -> không chào hàng, chỉ xin trao đổi
  invest: [
    "{Chào|Hi} {{author|bạn}} ạ, em {đọc|thấy} bài {của bạn|mình}{#if group} trong nhóm {{group}}{/if} " +
      "về {việc|kế hoạch} {gọi vốn|tìm đối tác}. " +
      "Em {cũng|đang} {làm|quan tâm} {mảng|hướng} này, {trao đổi|nói chuyện} thêm {được không|nhé} ạ?",
  ],
  // Bài chia sẻ sản phẩm/dự án của chính họ -> khen + kết nối, KHÔNG chào hàng
  share: [
    "{Chào|Hi} {{author|bạn}}, em {đọc|thấy} bài {chia sẻ|giới thiệu} {của bạn|mình}{#if group} trong nhóm {{group}}{/if}. " +
      "Ý tưởng {hay|thú vị} đấy ạ — em {cũng|đang} {làm|quan tâm} {mảng|hướng} này, " +
      "{kết nối|trao đổi} thêm {được không|nhé} ạ?",
  ],
  // Bài hỏi/nhờ tư vấn -> trả lời như người có kinh nghiệm
  ask: [
    "{Chào|Hi} {{author|bạn}} ạ, em {thấy|đọc} bài {bạn|mình} {hỏi|nhờ tư vấn}{#if group} trong nhóm {{group}}{/if}. " +
      "Vụ này em {có|từng} {gặp|trải qua} rồi, {chia sẻ|góp ý} {với bạn|cho mình} {một chút|đôi điều} {được không|nhé} ạ?",
  ],
  // Bài quảng cáo sản phẩm -> khen/ngỏ ý hợp tác
  promote: [
    "{Chào|Hi} {{author|bạn}} ạ, em {đọc|thấy} bài {giới thiệu|ra mắt}{#if group} trong nhóm {{group}}{/if}. " +
      "{Sản phẩm|Dịch vụ} {của bạn|mình} {khá|rất} {phù hợp|hợp} {tệp|nhóm} khách em đang có — " +
      "{bàn|trao đổi} {hợp tác|kết nối} {được không|nhé} ạ?",
  ],
};

/** Mẫu SĐT: CHỈ dùng khi bài viết thật sự có số điện thoại. */
export const PHONE_TEMPLATE =
  "{Chào|Alo|Hi} {{author|bạn}} ạ, em {thấy|đọc} số {{phone}} trong bài {đăng|viết}. " +
  "Em {liên hệ|gọi} qua đây cho {tiện|đỡ phiền} ạ — {bên em|bên mình} {có|đang có} " +
  "{hàng|sản phẩm} {đúng|hợp} nhu cầu, {gửi|share} báo giá {được không|nhé} ạ?";

/**
 * Mẫu mặc định KHÔNG được lưu vào db. Nếu lưu, người dùng nâng cấp code sẽ vẫn
 * chạy mẫu cũ đã ghi trong db.json và sửa mẫu trong code không có tác dụng.
 * Chỉ mẫu do người dùng tự nhập mới được lưu (customTemplates / templateOverride).
 */

export const DEFAULT_SETTINGS = {
  templateOverride: "", // rỗng = dùng DEFAULT_TEMPLATES
  customTemplates: [], // mẫu người dùng tự thêm (được lưu)
  autoSend: false,
  requirePhone: false,
  maxPerLead: 1,
  hourly: DM_LIMITS.hourly,
  daily: DM_LIMITS.daily,
  perRun: DM_LIMITS.perRun,
  useAi: false,
  aiModel: "",
  aiPrompt: "",
};

export function db() {
  const d = getDb();
  d.outreach ||= { settings: {}, items: [] };
  const st = (d.outreach.settings ||= {});
  if (!Array.isArray(st.customTemplates)) st.customTemplates = [];
  d.outreach.settings = { ...DEFAULT_SETTINGS, ...st };
  // Bản cũ lưu nguyên danh sách mặc định thành "mẫu riêng" (mất lọc theo ý định): trả về mặc định.
  const own = [d.outreach.settings.templateOverride, ...d.outreach.settings.customTemplates].filter(Boolean);
  if (own.length >= BUILTIN_TEMPLATES.length && own.every((t: string) => BUILTIN_TEMPLATES.includes(t))) {
    Object.assign(d.outreach.settings, { templateOverride: "", customTemplates: [] });
  }
  d.outreach.items ||= [];
  return d;
}

/** Toàn bộ mẫu dựng sẵn (mọi ý định), không gồm mẫu người dùng thêm. */
export const BUILTIN_TEMPLATES = [
  ...DEFAULT_TEMPLATES,
  ...Object.values(INTENT_TEMPLATES).flat(),
  PHONE_TEMPLATE,
];

/**
 * Toàn bộ mẫu đang dùng.
 * Nếu người dùng đã đặt mẫu riêng (templateOverride / customTemplates) thì
 * CHỈ dùng mẫu của họ — họ chủ động thì mình không trộn mẫu mặc định vào.
 */
export function allTemplates(settings: {templateOverride?: string; customTemplates?: string[]} | null = null): string[] {
  const st = settings || getSettings();
  const own = [st.templateOverride, ...(st.customTemplates || [])].filter(
    (x) => typeof x === "string" && x.trim(),
  );
  return own.length ? own.filter((x): x is string => !!x) : BUILTIN_TEMPLATES;
}

export function getSettings() {
  const st = db().outreach.settings;
  return { ...st, templates: allTemplates(st) };
}

export function saveSettings(patch = {}) {
  const d = db();
  const allow = Object.keys(DEFAULT_SETTINGS);
  for (const [k, v] of Object.entries(patch)) {
    if (k === "customTemplates") {
      if (Array.isArray(v)) {
        d.outreach.settings.customTemplates = v
          .filter((x) => typeof x === "string" && x.trim())
          .slice(0, 30)
          .map((x) => x.slice(0, 4000));
      }
      continue;
    }
    if (!allow.includes(k)) continue;
    if (["hourly", "daily", "perRun", "maxPerLead"].includes(k)) {
      const n = Math.floor(Number(v));
      if (Number.isFinite(n) && n >= 1) d.outreach.settings[k] = n;
    } else if (["autoSend", "requirePhone", "useAi"].includes(k)) {
      d.outreach.settings[k] = !!v;
    } else if (typeof v === "string") {
      d.outreach.settings[k] = v.slice(0, 4000);
    }
  }
  saveDb();
  return getSettings();
}
