// Navigation hubs contain tabs; a tab may group several pages ("views").
// A page key is a tab id, or "inbox:message" / "inbox:comment" (one tab, two kinds).

interface NavTab { key: string; label: string; slug: string; views?: [key: string, label: string, slug: string][] }
export interface Hub { id: string; icon: string; name: string; tabs: NavTab[] }

// slug = the tab's part of its URL: /<hub id>/<slug>. A hub with a single tab lives at /<hub id> alone.
const t = (key: string, label: string, slug: string, views?: NavTab["views"]): NavTab => ({ key, label, slug, views });

export const HUBS: Hub[] = [
  { id: "today", icon: "◈", name: "Hôm nay", tabs: [t("approvals", "Chờ duyệt", "approvals"), t("overview", "Tổng quan", "overview"), t("alerts", "Cảnh báo", "alerts"), t("orchestrator", "Đang chạy", "running"), t("jobs", "Hàng đợi", "queue"), t("logs", "Nhật ký", "logs")] },
  { id: "post", icon: "✍", name: "Đăng bài", tabs: [t("ideas", "Ý tưởng", "ideas"), t("content-review", "Hội đồng AI", "review"), t("calendar", "Lịch đăng", "calendar"), t("post-facebook", "Facebook", "facebook"), t("post-instagram", "Instagram", "instagram"), t("post-tiktok", "TikTok", "tiktok"), t("post-youtube", "YouTube", "youtube"), t("jv-write", "Viết bài bằng AI", "write")] },
  { id: "video-studio", icon: "🎬", name: "Video Studio", tabs: [t("video-studio", "Dựng video", "studio")] },
  { id: "try-on", icon: "👗", name: "Thay trang phục", tabs: [t("jv-tryon", "Thay đổi trang phục", "try-on")] },
  { id: "find", icon: "⌖", name: "Tìm khách", tabs: [
    t("mk-groups", "Săn nhóm", "groups", [["mk-groups", "Tìm & vào nhóm, quét từ khoá", "groups"], ["groupfeed", "Đọc bài mới trong nhóm", "group-feed"]]),
    t("mk-leads", "Khách tiềm năng", "leads", [["mk-leads", "Cần trả lời (AI chấm)", "leads"], ["leads", "Tất cả khách & SĐT", "all-leads"]]),
    t("mk-radar", "Radar bình luận", "radar"),
    t("campaigns", "Bình luận & tương tác", "campaigns", [["campaigns", "Tự bình luận theo lịch", "campaigns"], ["engage", "Thả tim / bình luận một lượt", "engage"]]),
  ] },
  { id: "analytics", icon: "▤", name: "Phân tích", tabs: [t("an-tiktok", "TikTok", "tiktok"), t("an-facebook", "Facebook", "facebook")] },
  { id: "inbox", icon: "✉", name: "Hộp thư", tabs: [t("inbox:message", "Tin nhắn", "message"), t("inbox:comment", "Bình luận", "comment"), t("chat-hub", "Zalo · Telegram", "chat", [["chat-hub", "Hộp chat", "chat"], ["chat-hub:connections", "Kết nối kênh", "connections"], ["chat-hub:reply-settings", "Cách trả lời", "reply-settings"], ["chat-hub:documents", "Tài liệu", "documents"], ["chat-hub:learning", "Bot tự học", "learning"], ["chat-hub:bot-tester", "Thử bot", "bot-tester"], ["chat-hub:tags-templates", "Thẻ & câu mẫu", "tags-templates"], ["chat-hub:staff", "Nhân viên", "staff"]]), t("chat-hub:customers", "CRM khách hàng", "customers"), t("customer-care", "Chăm khách", "care"), t("jv-rm", "Nhắn lại khách cũ", "remarketing"), t("jv-chatbot", "Chatbot", "chatbot")] },
  { id: "ai", icon: "✦", name: "Trợ lý AI", tabs: [t("agent", "Trợ lý AI", "agent"), t("ai-usage", "Chi phí AI", "usage"), t("lab-biz", "Hồ sơ thương hiệu", "brand"), t("jv-brain", "Bộ não", "brain"), t("ai-inspector", "AI Inspector", "inspector", [["ai-inspector", "Lịch sử", "inspector"], ["ai-inspector:playground", "Playground", "inspector-playground"], ["ai-inspector:compare", "So sánh", "inspector-compare"], ["ai-inspector:versions", "Phiên bản", "inspector-versions"], ["ai-inspector:tests", "Kiểm thử", "inspector-tests"], ["ai-inspector:settings", "Cài đặt", "inspector-settings"]])] },
  { id: "setup", icon: "⚙", name: "Thiết lập", tabs: [t("accounts", "Tài khoản", "accounts"), t("business-profile", "Hồ sơ doanh nghiệp", "business-profile"), t("settings", "Cài đặt", "settings"), t("jv-hooks", "Webhook", "webhooks"), t("ops", "Tính năng", "features")] },
];

export const viewsOf = (tab: NavTab): [string, string, string][] => tab.views ?? [[tab.key, tab.label, tab.slug]];
const owns = (tab: NavTab, key: string) => viewsOf(tab).some(([k]) => k === key);

export const ALL_KEYS = new Set(HUBS.flatMap((h) => h.tabs.flatMap((tab) => viewsOf(tab).map(([k]) => k))));
export const DEFAULT_KEY = "overview";
const PATHS = new Map(HUBS.flatMap((hub) => hub.tabs.flatMap((tab) => viewsOf(tab).map(([key, , slug]) => [key, hub.tabs.length === 1 ? `/${hub.id}` : `/${hub.id}/${slug}`] as const))));
export const dashboardPath = (key: string) => key === DEFAULT_KEY ? "/" : PATHS.get(key) ?? "/";
const dashboardKeysByPath = new Map([...ALL_KEYS].map((key) => [dashboardPath(key), key]));
export const dashboardKeyAtPath = (pathname: string) => dashboardKeysByPath.get(pathname);
export const hubOf = (key: string): Hub => HUBS.find((h) => h.tabs.some((tab) => owns(tab, key))) ?? HUBS[0];
export const tabOf = (key: string): NavTab | undefined => hubOf(key).tabs.find((tab) => owns(tab, key));
/** Keys that carry a badge number under a hub/tab (sum of its views). */
export const keysOf = (tab: NavTab) => viewsOf(tab).map(([k]) => k);

export const TITLES: Record<string, string> = {
  engage: "Thả cảm xúc và bình luận hàng loạt",
  "inbox:message": "Tin nhắn của khách",
  "inbox:comment": "Bình luận của khách",
  agent: "Trợ lý AI tự vận hành",
  campaigns: "Tự bình luận trong group",
  approvals: "Chờ duyệt",
  overview: "Tổng quan",
  alerts: "Trung tâm cảnh báo",
  "ai-usage": "Quản lý chi phí AI",
  "ai-inspector": "AI Inspector — lịch sử các lượt AI",
  "ai-inspector:settings": "AI Inspector — cài đặt",
  "ai-inspector:playground": "AI Inspector — Playground", "ai-inspector:compare": "AI Inspector — so sánh",
  "ai-inspector:versions": "AI Inspector — phiên bản prompt", "ai-inspector:tests": "AI Inspector — kiểm thử",
  "business-profile": "Hồ sơ doanh nghiệp",
  accounts: "Tài khoản",
  ops: "Tính năng",
  jobs: "Hàng đợi",
  logs: "Nhật ký",
  settings: "Cài đặt",
  calendar: "Lịch đăng",
  ideas: "Ý tưởng nội dung",
  "content-review": "Hội đồng AI",
  groupfeed: "Bài trong group",
  "customer-care": "Chăm khách — nhắn tin riêng cho từng lead",
  "jv-brain": "Bộ não", "jv-chatbot": "Chatbot", "jv-write": "Trợ lý AI đăng bài — viết bài, tạo ảnh/video", "jv-tryon": "Thay đổi trang phục — ghép trang phục lên người mẫu bằng agy",
  "lab-biz": "Hồ sơ doanh nghiệp",
  "chat-hub": "Hộp chat Zalo · Telegram · Fanpage", "chat-hub:connections": "Kết nối kênh chat", "chat-hub:reply-settings": "Cách bot trả lời", "chat-hub:documents": "Tài liệu cho bot", "chat-hub:learning": "Bot tự học", "chat-hub:bot-tester": "Thử bot", "chat-hub:customers": "Khách hàng Kênh Chat", "chat-hub:tags-templates": "Thẻ & câu mẫu", "chat-hub:staff": "Nhân viên Kênh Chat", "video-studio": "Dựng video",
  "jv-rm": "Remarketing — nhắn lại cho khách",
  "post-facebook": "Đăng bài lên Facebook", "post-instagram": "Đăng bài lên Instagram", "post-tiktok": "Đăng bài lên TikTok", "post-youtube": "Đăng bài lên YouTube",
  "mk-radar": "Radar bình luận", "mk-leads": "Khách tiềm năng", "mk-groups": "Săn nhóm & bài",
  "jv-hooks": "Tích hợp (webhook)",
  orchestrator: "Bảng điều phối — mọi việc đang chạy",
  leads: "Săn khách",
  "an-tiktok": "Phân tích TikTok",
  "an-facebook": "Phân tích Facebook",
};
