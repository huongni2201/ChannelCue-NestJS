// Navigation hubs contain tabs; a tab may group several pages ("views").
// A page key is a tab id, or "inbox:message" / "inbox:comment" (one tab, two kinds).

export interface NavTab { key: string; label: string; views?: [key: string, label: string][] }
export interface Hub { id: string; icon: string; name: string; tabs: NavTab[] }

const t = (key: string, label: string, views?: NavTab["views"]): NavTab => ({ key, label, views });

export const HUBS: Hub[] = [
  { id: "today", icon: "◈", name: "Hôm nay", tabs: [t("duyet", "Chờ duyệt"), t("overview", "Tổng quan"), t("orchestrator", "Đang chạy"), t("jobs", "Hàng đợi"), t("logs", "Nhật ký")] },
  { id: "post", icon: "✍", name: "Đăng bài", tabs: [t("calendar", "Lịch đăng"), t("post-facebook", "Facebook"), t("post-instagram", "Instagram"), t("post-tiktok", "TikTok"), t("post-youtube", "YouTube"), t("jv-write", "Viết bài bằng AI"), t("lab-research", "Nghiên cứu trước khi đăng"), t("jv-skills", "Mẫu bài viết"), t("lab-video", "Video Lab")] },
  { id: "video-studio", icon: "🎬", name: "Video Studio", tabs: [t("video-studio", "Dựng video")] },
  { id: "find", icon: "⌖", name: "Tìm khách", tabs: [
    t("mk-groups", "Săn nhóm", [["mk-groups", "Tìm & vào nhóm, quét từ khoá"], ["groupfeed", "Đọc bài mới trong nhóm"]]),
    t("mk-leads", "Khách tiềm năng", [["mk-leads", "Cần trả lời (AI chấm)"], ["leads", "Tất cả khách & SĐT"]]),
    t("mk-radar", "Radar bình luận"),
    t("campaigns", "Bình luận & tương tác", [["campaigns", "Tự bình luận theo lịch"], ["engage", "Thả tim / bình luận một lượt"]]),
  ] },
  { id: "analytics", icon: "▤", name: "Phân tích", tabs: [t("an-tiktok", "TikTok"), t("an-facebook", "Facebook")] },
  { id: "inbox", icon: "✉", name: "Hộp thư", tabs: [t("inbox:message", "Tin nhắn"), t("inbox:comment", "Bình luận"), t("chat-hub", "Zalo · Telegram", [["chat-hub", "Hộp chat"], ["chat-hub:connections", "Kết nối kênh"], ["chat-hub:reply-settings", "Cách trả lời"], ["chat-hub:documents", "Tài liệu"], ["chat-hub:learning", "Bot tự học"], ["chat-hub:bot-tester", "Thử bot"], ["chat-hub:customers", "Khách hàng"], ["chat-hub:tags-templates", "Thẻ & câu mẫu"], ["chat-hub:staff", "Nhân viên"]]), t("customer-care", "Chăm khách"), t("jv-rm", "Nhắn lại khách cũ"), t("jv-chatbot", "Chatbot")] },
  { id: "ai", icon: "✦", name: "Trợ lý AI", tabs: [t("agent", "Trợ lý AI"), t("lab-biz", "Hồ sơ thương hiệu"), t("jv-brain", "Bộ não")] },
  { id: "setup", icon: "⚙", name: "Thiết lập", tabs: [t("accounts", "Tài khoản"), t("settings", "Cài đặt"), t("jv-hooks", "Webhook"), t("ops", "Tính năng")] },
];

export const viewsOf = (tab: NavTab): [string, string][] => tab.views ?? [[tab.key, tab.label]];
const owns = (tab: NavTab, key: string) => viewsOf(tab).some(([k]) => k === key);

export const ALL_KEYS = new Set(HUBS.flatMap((h) => h.tabs.flatMap((tab) => viewsOf(tab).map(([k]) => k))));
export const DEFAULT_KEY = "overview";
export const dashboardPath = (key: string) => key === DEFAULT_KEY ? "/" : key === "chat-hub" ? "/inbox/chat" : `/${key.replace(":", "/")}`;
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
  duyet: "Chờ duyệt",
  overview: "Tổng quan",
  accounts: "Tài khoản",
  ops: "Tính năng",
  jobs: "Hàng đợi",
  logs: "Nhật ký",
  settings: "Cài đặt",
  calendar: "Lịch đăng",
  groupfeed: "Bài trong group",
  "customer-care": "Chăm khách — nhắn tin riêng cho từng lead",
  "jv-brain": "Bộ não", "jv-chatbot": "Chatbot", "jv-write": "Trợ lý AI đăng bài — viết bài, tạo ảnh/video", "jv-skills": "Kỹ năng",
  "lab-biz": "Hồ sơ doanh nghiệp", "lab-research": "Nghiên cứu AI", "lab-video": "Video Lab — phân tích & làm lại",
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
