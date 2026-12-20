/**
 * TikTok — logic thật cho kênh TikTok.
 *
 * Nguyên tắc của file này: KHÔNG giả lập thành công. Hàm nào không chắc chắn thì
 * trả `{ ok: false, reason }` bằng tiếng Việt để UI/agent nói đúng với người dùng,
 * và hàm dựng URL thì trả `""` khi đầu vào là rác.
 *
 * Vì sao một nửa danh mục phải chạy trong trình duyệt (transport = "browser"):
 *   • TikTok ký mọi request web API bằng `X-Bogus` (kèm `msToken`, có nơi còn
 *     `_signature`) do chính JS trên trang tính từ query + UA + thời điểm. Server
 *     không tự tính lại được nếu không chạy đúng bundle của TikTok — mà bundle đó
 *     đổi vài tuần một lần. Fetch thô (từ server hay từ tab) đều trả
 *     `status_code: 10201` / danh sách rỗng.
 *   • Các thao tác GHI còn cần cookie CSRF `tt_csrf_token` gửi kèm header/field.
 *   • Hộp thư (DM) chạy trên WebSocket protobuf (`im-api.tiktok.com`), không có
 *     REST tương đương.
 *   • Upload video là quy trình nhiều bước (xin token → PUT theo chunk → create),
 *     không phải một POST.
 * Vì vậy `OPERATIONS[].transport` tách rõ "http" (server tự GET bằng cookie được)
 * và "browser" (phải qua extension/Chrome của người dùng). Op nào transport
 * "browser" thì bị `ops.js` đánh `captureNeeded: true` ⇒ `runnable: false`.
 *
 * Lý do thứ ba, đo được ngày 17/11/2026 và khác hẳn chuyện chữ ký: các trang HTML
 * (`/@handle`, `/@handle/video/<id>`) KHÔNG trả HTML cho IP máy chủ nữa mà trả
 * trang thử thách của SlardarWAF (1.462 byte, `slardarClient:"SlardarWAF"`,
 * `Please wait...`, `_wafchallengeid`, không có `__UNIVERSAL_DATA_FOR_REHYDRATION__`).
 * Nghĩa là 4 op từng tưởng "GET tĩnh, không cần chữ ký" cũng không chạy được từ
 * server. Chúng mang thêm cờ `wafBlocked: true` để `ops.js` nói đúng nguyên nhân
 * với người dùng thay vì đổ lỗi cho cookie. Chỉ `account.check` (passport JSON)
 * và `video.oembed` (endpoint công khai) là thật sự gọi được từ server.
 */

export const PLATFORM = "tiktok";

/** Host + cookie của kênh. `sessionid` là cookie DUY NHẤT chứng minh đã đăng nhập. */
export const HOSTS = ["www.tiktok.com", "tiktok.com"];
export const LOGIN_URL = "https://www.tiktok.com/";
export const COOKIE_DOMAIN = ".tiktok.com";
export const REQUIRED_COOKIES = ["sessionid"];
/**
 * Cookie phụ — không dùng để kết luận "còn phiên", nhưng thiếu thì một số thao
 * tác hỏng: `tt_csrf_token` là CSRF token mà thao tác GHI phải gửi kèm,
 * `msToken`/`ttwid`/`uid_tt`/`tt_chain_token` là định danh phiên cho API web.
 */
export const OPTIONAL_COOKIES = ["tt_csrf_token", "msToken", "ttwid", "uid_tt", "tt_chain_token", "odin_tt"];

/* ══════════════════════════════ 1. Endpoint ══════════════════════════════ */

/**
 * Endpoint thật đang dùng. Chỉ những endpoint dưới đây được nhắc trong notes
 * của ops.js, để không có URL "trên trời" nào lọt vào danh mục.
 */
export const ENDPOINTS = {
  // GET thuần, chỉ cần cookie — server tự gọi được.
  accountInfo: "https://www.tiktok.com/passport/web/account/info/?aid=1459",
  profilePage: "https://www.tiktok.com/@", // + handle
  videoPage: "https://www.tiktok.com/@", // + handle + /video/ + id
  oembed: "https://www.tiktok.com/oembed?url=",
  // API web — cần chữ ký X-Bogus/msToken ⇒ chỉ chạy trong trình duyệt.
  postItemList: "https://www.tiktok.com/api/post/item_list/",
  itemDetail: "https://www.tiktok.com/api/item/detail/",
  recommendList: "https://www.tiktok.com/api/recommend/item_list/",
  commentList: "https://www.tiktok.com/api/comment/list/",
  commentPublish: "https://www.tiktok.com/api/comment/publish/",
  itemDigg: "https://www.tiktok.com/api/commit/item/digg/",
  itemCollect: "https://www.tiktok.com/api/commit/item/collect/",
  followUser: "https://www.tiktok.com/api/commit/follow/user/",
  searchItem: "https://www.tiktok.com/api/search/item/full/",
  searchUser: "https://www.tiktok.com/api/search/user/full/",
  searchChallenge: "https://www.tiktok.com/api/search/challenge/full/",
  // Upload + hộp thư: không phải một HTTP request đơn.
  uploadAuth: "https://www.tiktok.com/api/v1/video/upload/auth/",
  videoCreate: "https://www.tiktok.com/api/v1/video/create/",
  itemDelete: "https://www.tiktok.com/api/item/delete/",
  imWebSocket: "wss://im-api.tiktok.com/ws/v2",
};

/* ═══════════════════════════ 2. Danh mục thao tác ═══════════════════════════ */

/**
 * Nguồn duy nhất cho `label` / `category` / `notes` của kênh TikTok.
 * `src/platforms/ops.js` đọc bảng này rồi ghép với phần wire (method/url/params/headers),
 * nên nhãn và ghi chú không thể lệch giữa hai file.
 *
 * transport: "http"    → server tự gọi bằng cookie của kênh (GET thuần).
 *            "browser" → phải chạy trong Chrome của người dùng qua extension
 *                        (cần chữ ký, cần DOM, hoặc nhiều bước).
 * needsSignature: request có `X-Bogus`/`msToken`/`_signature` hay không.
 */
export const OPERATIONS = [
  /* ------------------------------- Account ------------------------------- */
  {
    id: "account.check",
    label: "Kiểm tra đăng nhập",
    category: "Account",
    transport: "http",
    needsSignature: false,
    notes:
      "GET passport/web/account/info/?aid=1459 bằng cookie của kênh — endpoint này KHÔNG cần X-Bogus nên server tự gọi được. message=success + data.user_id ⇒ phiên còn sống; đối chiếu lại bằng isValidSession() trong src/platforms/tiktok.js. Đây là request chỉ đọc, không tính vào hạn mức đăng bài.",
  },
  {
    id: "account.profile",
    label: "Xem hồ sơ kênh",
    category: "Account",
    transport: "browser",
    needsSignature: false,
    wafBlocked: true,
    notes:
      "ĐO LẠI 17/11/2026: KHÔNG chạy được từ server. GET https://www.tiktok.com/@handle từ IP máy chủ nhận trang thử thách SlardarWAF (1.462 byte: slardarClient:\"SlardarWAF\", \"Please wait...\", _wafchallengeid) — không có <script id=\"__UNIVERSAL_DATA_FOR_REHYDRATION__\"> nên parseProfileHtml() trả ok:false. Phải chạy trong Chrome đang đăng nhập qua extension; muốn biết phiên còn sống thì dùng account.check (endpoint passport, không qua WAF).",
  },
  {
    id: "account.stats",
    label: "Thống kê follower và lượt tim",
    category: "Account",
    transport: "browser",
    needsSignature: false,
    wafBlocked: true,
    notes:
      "Cùng lần tải trang hồ sơ với account.profile — và cùng bị SlardarWAF chặn khi gọi từ server (đo 17/11/2026): trang thử thách không có blob rehydration nên không đọc được followerCount / heartCount / videoCount. Chỉ chạy được trong trình duyệt. Nếu đã chạy account.profile trong trình duyệt thì dùng lại kết quả, đừng tải trang hai lần — TikTok tính số lần tải trang hồ sơ vào dấu hiệu bất thường.",
  },

  /* -------------------------------- Video -------------------------------- */
  {
    id: "video.list",
    label: "Danh sách video của kênh",
    category: "Video",
    transport: "browser",
    needsSignature: true,
    notes:
      "API web post/item_list bắt buộc X-Bogus + msToken do JS của TikTok tính; gọi thiếu chữ ký chỉ nhận status_code 10201 hoặc danh sách rỗng. Vì vậy phải chạy qua trình duyệt/extension và capture request đã ký. Trang hồ sơ đôi khi có sẵn vài item đầu trong blob ⇒ dùng parseVideoList() nếu blob có itemList.",
  },
  {
    id: "video.detail",
    label: "Chi tiết một video",
    category: "Video",
    transport: "browser",
    needsSignature: false,
    wafBlocked: true,
    notes:
      "ĐO LẠI 17/11/2026: KHÔNG chạy được từ server. GET https://www.tiktok.com/@user/video/id từ IP máy chủ cũng nhận trang thử thách SlardarWAF như trang hồ sơ, nên không có blob rehydration để đọc mô tả/tác giả/nhạc/số liệu. Chạy trong trình duyệt, hoặc dùng video.oembed (endpoint công khai, xác minh đang chạy được) để lấy title/author_name/thumbnail_url khi chỉ cần biết video còn tồn tại.",
  },
  {
    id: "video.stats",
    label: "Số liệu chi tiết của video",
    category: "Video",
    transport: "browser",
    needsSignature: true,
    notes:
      "Số liệu realtime nằm ở api/item/detail (itemId) — endpoint này cần chữ ký X-Bogus nên chỉ chạy được trong trình duyệt. Còn trang video tĩnh (video.detail) cũng không dùng được từ server vì SlardarWAF, nên muốn có số liệu thì bắt buộc qua extension.",
  },
  {
    id: "video.comment",
    label: "Bình luận vào video",
    category: "Video",
    transport: "browser",
    needsSignature: true,
    notes:
      "POST api/comment/publish cần chữ ký X-Bogus + cookie tt_csrf_token gửi kèm request; server gọi thẳng sẽ bị từ chối (verify/10201). Body form-urlencoded thật còn vài field do trang tự thêm ⇒ phải capture từ extension rồi xác nhận trước khi dùng. Đây là hành động GHI: giữ nhịp 35 giây/lượt, tối đa 60 lượt/ngày mỗi kênh.",
  },
  {
    id: "video.like",
    label: "Thả tim một video",
    category: "Video",
    transport: "browser",
    needsSignature: true,
    notes:
      "POST api/commit/item/digg kèm chữ ký X-Bogus và tt_csrf_token — không thể gọi từ server. Thao tác ghi nên chỉ chạy trong trình duyệt; nhịp an toàn 35 giây/lượt (jitter 35–45 giây) và tối đa 60 lượt/ngày mỗi kênh để không bị TikTok gắn cờ spam.",
  },
  {
    id: "video.favorite",
    label: "Lưu video vào bộ sưu tập",
    category: "Video",
    transport: "browser",
    needsSignature: true,
    notes:
      "POST api/commit/item/collect cần chữ ký X-Bogus + tt_csrf_token, và bộ sưu tập phải tồn tại sẵn trên tài khoản. Chỉ chạy trong trình duyệt; nhịp 35 giây/lượt, tối đa 60 lượt/ngày mỗi kênh.",
  },
  {
    id: "video.oembed",
    label: "Metadata công khai của video",
    category: "Video",
    transport: "http",
    needsSignature: false,
    notes:
      "GET https://www.tiktok.com/oembed?url=<link video> là endpoint công khai, KHÔNG cần cookie và không cần chữ ký — trả title, author_name, thumbnail_url. Dùng để xác minh một video còn tồn tại khi kênh đang mất phiên, nhưng không có số liệu lượt xem.",
  },

  /* ------------------------------- Content ------------------------------- */
  {
    id: "video.publish",
    label: "Đăng video lên kênh",
    category: "Content",
    transport: "browser",
    needsSignature: true,
    notes:
      "Upload KHÔNG phải một POST: (1) xin upload token, (2) PUT file theo chunk rồi finalize, (3) POST api/v1/video/create kèm chữ ký. Cả ba bước đều cần chữ ký do JS TikTok tính và cần file thật trong trang ⇒ chỉ chạy được qua extension/Chrome (điều khiển DOM TikTok Studio), không dispatch từ server. Cần người duyệt nội dung trước khi đăng.",
  },
  {
    id: "video.delete",
    label: "Xoá một video của kênh",
    category: "Content",
    transport: "browser",
    needsSignature: true,
    notes:
      "Request xoá do TikTok Studio phát ra có chữ ký + tt_csrf_token; URL/body chưa được xác nhận nên phải capture từ extension rồi kiểm tra lại trước khi dùng. Không xoá được bằng HTTP thô từ server, và không có cách hoàn tác — luôn xác nhận với người dùng trước.",
  },

  /* -------------------------------- Social ------------------------------- */
  {
    id: "user.profile",
    label: "Xem hồ sơ người dùng khác",
    category: "Social",
    transport: "browser",
    needsSignature: false,
    wafBlocked: true,
    notes:
      "ĐO LẠI 17/11/2026: KHÔNG chạy được từ server. Hồ sơ công khai vẫn bị SlardarWAF chặn theo IP máy chủ (trang thử thách 1.462 byte, không có blob rehydration) — không phụ thuộc cookie, nên đừng tưởng thiếu cookie là nguyên nhân. Phải chạy trong trình duyệt của người dùng; hồ sơ riêng tư thì dù chạy trình duyệt cũng không có số liệu.",
  },
  {
    id: "user.follow",
    label: "Theo dõi người dùng",
    category: "Social",
    transport: "browser",
    needsSignature: true,
    notes:
      "POST api/commit/follow/user (type=1) cần chữ ký X-Bogus + tt_csrf_token ⇒ chỉ chạy trong trình duyệt. Không follow hàng loạt: giữ nhịp 35 giây/lượt và tối đa 60 lượt/ngày mỗi kênh, nếu không TikTok sẽ chặn tính năng theo dõi.",
  },
  {
    id: "user.unfollow",
    label: "Bỏ theo dõi người dùng",
    category: "Social",
    transport: "browser",
    needsSignature: true,
    notes:
      "Cùng endpoint api/commit/follow/user nhưng type=0, vẫn cần chữ ký X-Bogus + tt_csrf_token nên chỉ chạy trong trình duyệt. Bỏ theo dõi hàng loạt là dấu hiệu bot rõ nhất — giữ nhịp 35 giây/lượt và cân nhắc nói trước với người dùng.",
  },
  {
    id: "user.search",
    label: "Tìm người dùng theo từ khoá",
    category: "Social",
    transport: "browser",
    needsSignature: true,
    notes:
      "GET api/search/user/full cần chữ ký X-Bogus + msToken; JSON chỉ trả khi request do trang TikTok phát ra. Trong trình duyệt có thể đọc DOM trang /search?q= thay vì gọi API, nhưng cả hai đều phải chạy qua extension.",
  },

  /* -------------------------------- Inbox -------------------------------- */
  {
    id: "message.list",
    label: "Danh sách hội thoại riêng",
    category: "Inbox",
    transport: "browser",
    needsSignature: true,
    notes:
      "Hộp thư TikTok chạy trên WebSocket protobuf (im-api.tiktok.com), không có REST đơn giản: server không mở được phiên chat chỉ bằng cookie. Phải chạy qua trình duyệt — extension mở tab tin nhắn và đọc DOM, hoặc đăng ký conversation qua websocket của trang.",
  },
  {
    id: "message.send",
    label: "Gửi tin nhắn riêng",
    category: "Inbox",
    transport: "browser",
    needsSignature: true,
    notes:
      "Gửi DM cũng qua WebSocket im-api với khung protobuf đã ký theo phiên, chỉ làm được trong tab TikTok đang đăng nhập. Giữ nhịp 35 giây/lượt, tối đa 60 lượt/ngày mỗi kênh và phải có người duyệt nội dung trước khi gửi.",
  },
  {
    id: "message.read",
    label: "Đọc nội dung một hội thoại",
    category: "Inbox",
    transport: "browser",
    needsSignature: true,
    notes:
      "Mở hội thoại là đăng ký conversation qua WebSocket rồi nhận khung protobuf; không có endpoint HTTP để lấy nội dung. Extension phải mở đúng tab hội thoại và đọc DOM, nên op này chỉ chạy trong trình duyệt.",
  },

  /* ------------------------------ Discovery ------------------------------ */
  {
    id: "feed.recommended",
    label: "Feed đề xuất (For You)",
    category: "Discovery",
    transport: "browser",
    needsSignature: true,
    notes:
      "GET api/recommend/item_list cần msToken + X-Bogus; thiếu chữ ký thì trả danh sách rỗng chứ không báo lỗi rõ ràng. Chỉ chạy trong trình duyệt, và feed For You khác nhau theo từng phiên nên kết quả không tái lập được.",
  },
  {
    id: "search.videos",
    label: "Tìm video theo từ khoá",
    category: "Discovery",
    transport: "browser",
    needsSignature: true,
    notes:
      "GET api/search/item/full cần chữ ký X-Bogus + msToken, phân trang bằng offset; server gọi thẳng sẽ nhận danh sách rỗng. Chỉ chạy trong trình duyệt/extension, và nên giới hạn số trang mỗi lần tìm.",
  },
  {
    id: "search.hashtags",
    label: "Tìm hashtag theo từ khoá",
    category: "Discovery",
    transport: "browser",
    needsSignature: true,
    notes:
      "GET api/search/challenge/full cần chữ ký X-Bogus nên chỉ chạy trong trình duyệt. Trang /tag/<tag> thì tải tĩnh được nhưng chỉ có vài video đầu và không có số liệu đầy đủ của hashtag.",
  },
  {
    id: "video.comments",
    label: "Đọc bình luận của video",
    category: "Discovery",
    transport: "browser",
    needsSignature: true,
    notes:
      "GET api/comment/list (aweme_id, cursor) cần chữ ký X-Bogus; server không gọi được. Trong trình duyệt có thể cuộn trang video và đọc DOM thay vì gọi API, nhưng vẫn phải qua extension và nên dừng sau vài trang để không bị chặn.",
  },

  /* ------------------------------- Advanced ------------------------------ */
  {
    id: "http.request",
    label: "HTTP tuỳ ý",
    category: "Advanced",
    transport: "http",
    needsSignature: false,
    notes:
      "Gọi endpoint bất kỳ bằng cookie TikTok của kênh — KHÔNG tự thêm chữ ký. Chỉ dùng cho endpoint không cần X-Bogus (passport, oembed, trang HTML); endpoint API cần chữ ký thì phải capture từ trình duyệt rồi dán nguyên query đã ký vào đây.",
  },
];

const BY_ID = new Map(OPERATIONS.map((o) => [o.id, o]));

/** Lấy mô tả một thao tác (hoặc null). */
export function getOperation(action: string) {
  return BY_ID.get(String(action || "")) || null;
}

/** Tập id thao tác — dùng cho test đối chiếu với ops.js. */
export const OPERATION_IDS = OPERATIONS.map((o) => o.id);

export * from "./tiktok-data.js";
export * from "./tiktok-rate.js";
import { kindOfAction, RATE_LIMITS } from "./tiktok-rate.js";

/* ══════════════════════════ 7. Mô tả kế hoạch (cho agent) ══════════════════════════ */

/** Khoảng thời gian bằng tiếng Việt: 80_000 → "1 phút 20 giây". */
export function durationText(ms: number) {
  const total = Math.max(0, Math.round(Number(ms) || 0));
  const sec = Math.round(total / 1000);
  if (sec < 60) return `${sec} giây`;
  const m = Math.floor(sec / 60);
  const r = sec % 60;
  return r ? `${m} phút ${r} giây` : `${m} phút`;
}

const ACTION_VERBS: Record<string, string> = {
  "account.check": "kiểm tra phiên đăng nhập",
  "account.profile": "tải hồ sơ kênh",
  "account.stats": "đọc thống kê kênh",
  "video.list": "lấy danh sách video",
  "video.detail": "tải chi tiết video",
  "video.stats": "lấy số liệu video",
  "video.comment": "bình luận video",
  "video.like": "thả tim video",
  "video.favorite": "lưu video",
  "video.oembed": "lấy metadata video",
  "video.publish": "đăng video",
  "video.delete": "xoá video",
  "user.profile": "tải hồ sơ người dùng",
  "user.follow": "theo dõi người dùng",
  "user.unfollow": "bỏ theo dõi người dùng",
  "user.search": "tìm người dùng",
  "message.list": "lấy danh sách hội thoại",
  "message.send": "gửi tin nhắn riêng",
  "message.read": "đọc hội thoại",
  "feed.recommended": "lấy feed đề xuất",
  "search.videos": "tìm video",
  "search.hashtags": "tìm hashtag",
  "video.comments": "đọc bình luận",
  "http.request": "gọi HTTP",
};

/**
 * Mô tả bằng tiếng Việt việc sắp làm + thời gian dự kiến, để agent nói trước cho
 * người dùng (không tự chạy hàng loạt im lặng).
 *
 *   describePlan({ action: "video.comment", count: 3 })
 * → { text: 'Kế hoạch: bình luận video ×3 — … dự kiến khoảng 1 phút 20 giây …',
 *     etaMs, etaText, count, kind, perActionMs, dailyCap, transport, referenceOnly }
 */
export function describePlan({ action = "read", count = 1 } = {}) {
  const id = String(action || "read");
  const kind = kindOfAction(id);
  const spec = RATE_LIMITS[kind];
  const op = getOperation(id);
  const n = Math.max(1, Math.floor(Number(count) || 1));
  const per = spec.minGapMs + Math.round(spec.jitterMs / 2); // trung bình của jitter
  const etaMs = spec.overheadMs + (n - 1) * per;
  const etaText = durationText(etaMs);
  const verb = ACTION_VERBS[id] || op?.label || (kind === "read" ? "đọc dữ liệu" : "tương tác");

  const lines = [
    `Kế hoạch: ${verb} ×${n} (${spec.label}).`,
    n > 1
      ? `Mỗi lượt cách nhau ${Math.round(spec.minGapMs / 1000)}–${Math.round((spec.minGapMs + spec.jitterMs) / 1000)} giây, dự kiến mất khoảng ${etaText}.`
      : `Dự kiến khoảng ${etaText}.`,
    `Giới hạn an toàn: tối đa ${spec.dailyCap} lượt ${spec.label} mỗi ngày cho mỗi kênh.`,
  ];
  if (op?.transport === "browser") {
    lines.push("Việc này phải chạy trong Chrome đang đăng nhập TikTok qua extension (TikTok yêu cầu chữ ký X-Bogus hoặc thao tác DOM).");
  }
  if (n > spec.dailyCap) {
    lines.push(`Số lượt xin làm (${n}) vượt hạn mức/ngày — hệ thống sẽ dừng ở ${spec.dailyCap} lượt và để phần còn lại sang hôm sau.`);
  }

  return {
    action: id,
    label: op?.label || verb,
    count: n,
    kind,
    transport: op?.transport || "http",
    referenceOnly: Boolean(op && op.transport === "browser"),
    perActionMs: per,
    overheadMs: spec.overheadMs,
    etaMs,
    etaText,
    dailyCap: spec.dailyCap,
    text: lines.join(" "),
  };
}
