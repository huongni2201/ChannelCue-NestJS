// Trang/JSON 503 chung cho module nghiệp vụ chưa sẵn sàng (xem AppLifecycle).
export type ModuleName = "chat-hub" | "video-studio";

/** Trả 503 (JSON, hoặc trang HTML khi trình duyệt mở) cho route của module chưa khởi động xong hoặc khởi động lỗi. */
export function respondNotReady(req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse, name: ModuleName) {
  const label = name === "chat-hub" ? "Kênh Chat đa nền tảng" : "Dựng video";
  if (req.method !== "GET" || !req.headers.accept?.includes("text/html")) {
    res.writeHead(503, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    res.end(JSON.stringify({ error: `${label} chưa sẵn sàng.` }));
    return true;
  }
  const alternatives =
    name === "chat-hub"
      ? [
          ["Hộp thư", "Tin nhắn Zalo và bình luận Facebook về chung một chỗ, có gợi ý trả lời bằng AI.", "/inbox/message"],
          ["Tài khoản", "Thêm Zalo / Facebook / TikTok, đăng nhập trực tiếp trong app.", "/setup/accounts"],
          ["Chăm khách", "Soạn và gửi tin nhắn riêng cho từng khách tiềm năng.", "/inbox/care"],
        ]
      : [
          ["Studio", "Tạo ảnh và video bằng AI trình duyệt đã cấu hình trong Cài đặt.", "/post/write"],
          ["Nghiên cứu", "Dựng kịch bản video remake từ nội dung có sẵn.", "/video-studio"],
        ];
  const html = `<!doctype html><html lang="vi"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>ChannelCue · ${label} chưa sẵn sàng</title>
<style>
  :root{color-scheme:light dark}
  body{margin:0;font:15px/1.6 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;
       background:#0f1115;color:#e6e8ee;display:flex;min-height:100vh;align-items:center;justify-content:center}
  .box{max-width:560px;padding:32px 28px}
  h1{font-size:19px;margin:0 0 6px}
  p.lead{margin:0 0 20px;color:#9aa3b2}
  .note{background:#1a1f2b;border:1px solid #2a3243;border-radius:10px;padding:12px 14px;margin:0 0 22px;font-size:13.5px;color:#b9c1d0}
  code{background:#252c3a;padding:1px 5px;border-radius:4px;font-size:12.5px}
  h2{font-size:13px;text-transform:uppercase;letter-spacing:.06em;color:#7d8698;margin:0 0 10px}
  ul{list-style:none;padding:0;margin:0}
  li{padding:11px 0;border-top:1px solid #232a36}
  li:first-child{border-top:0}
  a{color:#6aa8ff;text-decoration:none;font-weight:600}
  a:hover{text-decoration:underline}
  .d{display:block;color:#9aa3b2;font-size:13px;font-weight:400;margin-top:2px}
</style></head><body><div class="box">
  <h1>${label} chưa sẵn sàng</h1>
  <p class="lead">Xem nhật ký máy chủ của module <code>${name}</code>, sau đó tải lại trang.</p>
  <h2>Dùng thay thế</h2>
  <ul>${alternatives.map(([t, d, href]) => `<li><a href="${href}">${t}<span class="d">${d}</span></a></li>`).join("")}</ul>
</div></body></html>`;
  res.writeHead(503, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
  res.end(html);
  return true;
}
