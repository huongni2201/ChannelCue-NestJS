const TRANSIENT_LINE_RE = new RegExp(
  "^(?:"
  + [
    // Tiếng Việt — trạng thái tìm kiếm/tư duy/tải tạm của Gemini, ChatGPT, Muse
    "(?:đang\\s+)?(?:tìm\\s+kiếm|tra\\s+cứu|nghiên\\s+cứu|suy\\s+nghĩ|tư\\s+duy|phân\\s+tích|tổng\\s+hợp|xử\\s+lý|chuẩn\\s+bị|tải|đọc|kiểm\\s+tra|dựng|xuất|tạo(?:\\s+(?:câu\\s+trả\\s+lời|phản\\s+hồi|báo\\s+cáo|nội\\s+dung|(?:hình\\s+)?ảnh(?:\\s+của\\s+bạn)?|video(?:\\s+của\\s+bạn)?))?)(?:\\s+(?:trên\\s+web|trên\\s+mạng|thông\\s+tin|nguồn|dữ\\s+liệu|kết\\s+quả|thêm|video(?:\\s+của\\s+bạn)?))?",
    "(?:hiển\\s+thị|ẩn|xem)\\s+quá\\s+trình\\s+(?:tư\\s+duy|suy\\s+nghĩ)",
    "quá\\s+trình\\s+(?:tư\\s+duy|suy\\s+nghĩ)",
    "đã\\s+(?:suy\\s+nghĩ|tư\\s+duy)\\s+trong\\s+[^\\n]{1,30}",
    "(?:đợi|chờ|vui\\s+lòng\\s+(?:đợi|chờ))(?:\\s+một\\s+chút|\\s+chút|\\s+trong\\s+giây\\s+lát)?",
    // Tiếng Anh — trạng thái tạm của Gemini / ChatGPT / Muse
    "(?:searching|browsing)(?:\\s+(?:the\\s+web|online|for\\s+[^\\n]{1,80}))?",
    "(?:thinking|reasoning|analyzing|analysing|processing|loading|researching|reading|checking|looking\\s+up|working\\s+on\\s+(?:it|your\\s+(?:video|image))|(?:generating|creating|rendering)(?:\\s+(?:a\\s+|your\\s+)?(?:response|image|video))?|video\\s+is\\s+being\\s+generated)",
    "(?:show|hide)\\s+thinking",
    "thought\\s+for\\s+[^\\n]{1,30}",
    "(?:just\\s+a\\s+(?:sec|second|moment)|one\\s+moment|please\\s+wait)",
  ].join("|")
  + ")[\\s.…:]*$",
  "i",
);

/**
 * Nhận diện chuỗi chỉ là trạng thái tạm của trang AI (vd. "Đang tìm kiếm trên web", "Searching the web", "Đang suy nghĩ…")
 * để không chụp nhầm làm kết quả cuối cùng.
 */
export function isTransientStatusText(text: string): boolean {
  const cleaned = String(text || "").replace(/\u00a0/g, " ").trim();
  if (!cleaned) return true;
  if (cleaned.length > 240) return false;
  if (/^#{1,6}\s/m.test(cleaned) || /[{\[]/.test(cleaned)) return false;
  const lines = cleaned.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length || lines.length > 4) return false;
  return lines.every((line) => TRANSIENT_LINE_RE.test(line));
}
