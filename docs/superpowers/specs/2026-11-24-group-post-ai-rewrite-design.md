# Đăng nhóm: lọc/bốc ngẫu nhiên nhóm, AI web viết lại nội dung, và tái cấu trúc extension

Trạng thái: **Đợt 1 đã làm** (plan `docs/superpowers/plans/2026-11-24-group-post-ai-rewrite.md`; driver thật chưa chạy với tài khoản AI thật). **Đợt 2 (extension sang TypeScript) đã làm** (plan `docs/superpowers/plans/2026-11-24-extension-typescript.md`; đã nạp thử trong Chromium thật, chưa chạy với Facebook/AI thật).

## Mục đích

Người dùng có ~1.000 nhóm Facebook nhưng nội dung (ví dụ du lịch) chỉ hợp một phần. Họ muốn:

1. Lọc nhóm theo tên (không phân biệt dấu), bốc ngẫu nhiên 10/20/50/100 nhóm để đăng.
2. Mỗi nhóm nhận một bản nội dung **được AI viết lại**, để Facebook không coi là spam. Việc này **tuỳ chọn**, không mặc định.
3. AI chạy bằng **trình duyệt ẩn** vào web ChatGPT / Gemini / Muse (Meta), nhà cung cấp chọn một lần ở **Thiết lập** và được lưu.
4. Bản viết lại lưu vào DB rồi vào hàng đợi đăng, đăng theo nhịp hiện có.
5. Extension lấy được cookie đăng nhập của ba trang AI giống cách lấy Facebook.
6. Code mới viết bằng TypeScript; phần JS còn lại (extension) được chuyển sang TS và tái cấu trúc để dễ mở rộng.

## Mục tiêu / không làm / điều tránh

Mục tiêu: bốn việc trên chạy được; thêm một nhà cung cấp AI hay một nền tảng cookie mới chỉ cần thêm một file.

Không làm: gọi API chính thức của OpenAI/Google/Meta; chọn model; kiểm tra trùng chủ đề trong cùng nhóm; bật `noCheck: false` cho toàn bộ `src/` (chỉ file mới phải qua kiểm tra kiểu).

Điều tránh: làm hỏng việc đăng nhóm đang chạy; để lộ cookie AI ra log/UI; để bước viết lại làm kẹt cả lượt đăng khi AI lỗi.

## Ràng buộc và rủi ro (người dùng đã biết)

- Điều khiển giao diện web ChatGPT/Gemini/Muse bằng tự động hoá thường trái điều khoản; tài khoản AI có thể bị khoá.
- Gemini dùng đăng nhập Google: đồng bộ cookie `.google.com` là đồng bộ cả tài khoản Google. Giao diện phải cảnh báo; khuyến nghị dùng "Đăng nhập trực tiếp" (profile riêng) cho Gemini.
- ChatGPT có thể gặp Cloudflare (`cf_clearance` gắn IP/trình duyệt) làm trình duyệt ẩn bị chặn.
- Mỗi bản viết lại có thể mất 10–60 giây; 100 nhóm là vài chục phút nếu một tab, ngắn hơn khi nhiều tab song song (nhưng tăng nguy cơ bị chặn/giới hạn tốc độ).
- Muse là "agent": có thể hỏi lại hoặc tự thêm hành động thay vì chỉ trả văn bản. Lệnh phải ép "chỉ trả bản viết lại, không hỏi lại".
- **Chưa kiểm chứng được:** selector và tên cookie bắt buộc của ba trang này. Chỉ lấy được sau khi một tài khoản thật đăng nhập; người dùng phải tự đăng nhập (tôi không nhập mật khẩu hộ).
- Extension: không có kiểm thử tự động cho phần chạm vào trang Facebook; tái cấu trúc ~3.500 dòng chỉ kiểm chứng được một phần.

## Các hướng đã cân nhắc (phần cách viết lại)

1. **Viết trước cho mọi nhóm, người dùng duyệt từng bản.** Bỏ: 100 bản phải xem.
2. **Viết ngay trước mỗi lần đăng.** Bỏ: nếu AI lỗi thì xử lý ngay lúc đăng, khó dùng lại, không lưu được.
3. **Viết một lượt trước khi chạy, lưu vào DB, rồi để bộ lập lịch có sẵn đăng (đã chọn).** Người dùng chọn hướng này: bản viết lại được lưu lại, bộ đăng đọc từ DB.

Hàng đợi: dùng chính bộ lập lịch `rotation` (đã lưu DB, chạy theo `nextAt`); không thêm cơ chế `cc_tasks` thứ hai.

## Thiết kế

### Đợt 1 — Backend + giao diện (TypeScript)

**Chọn nhóm** (`GroupPicker`, `shared.tsx`): lọc không dấu/không hoa thường; nút "Chọn hết kết quả lọc"; nút "Ngẫu nhiên" 10/20/50/100 trong kết quả đang lọc (bỏ nhóm cần duyệt), thay lựa chọn hiện có.

**Thiết lập** (tab Cài đặt): lưu trong `settings` của DB một lần, dùng cho mọi lượt đăng.
- Nhà cung cấp AI (ChatGPT / Gemini / Muse) và tài khoản AI dùng.
- **Trình duyệt** (mục mới, dùng chung cho cả bước viết lại): chạy ẩn hay hiện cửa sổ (`browserHeadless` đã có, đưa ra giao diện), đường dẫn Chrome tuỳ chọn (mặc định tự tìm bằng `browserExecutable`), và **số tab chạy song song khi viết lại, cấu hình riêng cho từng loại AI** (ChatGPT / Gemini / Muse mỗi loại một số; 1–12, mặc định 4).
- Ô bật viết lại trong form soạn bài là `aiRewrite` (mặc định tắt) và chỉ bật/tắt; nhà cung cấp và cấu hình trình duyệt lấy từ Thiết lập.

**Tài khoản AI:** thêm ba "pack" nền tảng (`ops/chatgpt.json`, `gemini.json`, `muse.json`: `loginUrl`, `cookieDomain`, cookie bắt buộc) để dùng lại `createAccount`, "Đăng nhập trực tiếp" và checkAccount hiện có. Muse ghi nhận số điện thoại/email; cookie bắt buộc xác định sau khi có tài khoản thật.

**Module `src/ai/webchat/`** (TS, strict, qua `tsconfig.check.json`):
- `driver.ts`: giao diện `{ url, newChat(page), send(page, prompt), readReply(page) }`.
- `chatgpt.ts`, `gemini.ts`, `muse.ts`: mỗi trang một driver (selector riêng).
- `index.ts`: `rewriteMany(jobs, { provider, account, tabs })` (`tabs` lấy từ cấu hình của đúng loại AI đang chọn) mở **một** phiên Playwright (tái dùng `openSession`: profile nếu có, không thì nạp cookie) và chạy tối đa `tabs` tab song song trong cùng phiên, mỗi tab một chat mới cho mỗi bản, trả văn bản. Nhiều tab dùng chung một context nên không vướng khoá profile (một profile chỉ mở một phiên).
- Lệnh: giữ nguyên ý, số điện thoại, đường link, giá, emoji; chỉ đổi câu chữ và cách mở đầu; không thêm khuyến mãi hay thông tin mới; chỉ trả bản viết lại.

**Dữ liệu lượt đăng:** thêm `aiRewrite` và `rewrites[groupId] = { text, provider, at, status: "ok"|"failed", error? }`. Trạng thái mới `rewriting` giữa `draft` và `running`.

**Luồng:** bấm bắt đầu → nếu `aiRewrite`: trạng thái `rewriting`, chia các nhóm cho tối đa `tabs` tab chạy song song (mỗi tab lấy nhóm kế tiếp khi xong, nghỉ ngẫu nhiên vài giây giữa các lần), mỗi bản xong thì lưu DB ngay; xong thì chuyển `running`. Khởi động lại giữa chừng: chỉ viết các nhóm còn thiếu. Có nút "viết lại các bản lỗi". `rotationStep` đăng `rewrites[gid].text` nếu có và `ok`, nếu không đăng bản gốc đã `spin`. Khi đang `rewriting` không cho sửa lượt đăng.

**Nền màu:** nếu bản viết lại dài hơn 130 ký tự thì dùng bản gốc.

**Kiểm thử:** hàm lọc không dấu, hàm bốc ngẫu nhiên, và đường quay về bản gốc khi `rewrite` lỗi (driver giả). Driver thật chỉ kiểm tra được bằng tài khoản thật.

### Đợt 2 — Extension sang TypeScript và tái cấu trúc

Chuyển nguồn ra `apps/extension/src/` (tracked trong git; hiện `apps/dashboard/assets/` chưa được theo dõi), build ra thư mục nạp được và sinh lại `channelcue-extension.zip`; thêm script `npm run build:extension`. Công cụ build chọn theo cái repo đã có (Vite/rolldown), tránh thêm phụ thuộc nếu không cần.

Cấu trúc đề xuất (hành vi giữ nguyên):

```
apps/extension/src/
  background/   index.ts, server-api.ts, settings.ts, bridge.ts (poll + bảng xử lý việc), alarms.ts, messages.ts
  platforms/    registry.ts và mỗi nền tảng một file (facebook, tiktok, zalo, chatgpt, gemini, muse)
  tasks/        scan.ts, dm.ts, bump.ts, browser.ts
  content/      content.ts, scan/*, fb-parse.ts, net-hook.ts (world MAIN)
  popup/, options/, shared/types.ts
```

Nền tảng là dữ liệu (`key, label, cookieDomain, hosts, required, loginUrl, identityCookie`); thêm AI = thêm một file và `host_permissions`. `manifest.json` thêm `chatgpt.com`, `gemini.google.com`/`.google.com`, `muse.ai` vào `host_permissions`. Người dùng phải gỡ và nạp lại extension.

## Để người xây quyết

- Tên cookie bắt buộc và selector của ba trang AI (cần tài khoản đăng nhập thật).
- Công cụ bundle extension.
- Vị trí chính xác của form thiết lập trong tab Cài đặt hiện có.

## Quyết định của tôi (người dùng kiểm tra)

- Khi bước viết lại lỗi cho một nhóm: **đăng bản gốc**, ghi vào lịch sử, không dừng lượt đăng.
- Chat mới cho mỗi bản; một trình duyệt, nhiều tab song song. Số tab cấu hình riêng cho từng loại AI, mặc định 4, tối đa 12 (do người dùng chọn). Chạy song song nhanh hơn nhưng 12 tab cùng lúc dễ chạm giới hạn tốc độ hoặc bị chặn; người dùng chỉnh được ở Thiết lập. Nếu một tab gặp giới hạn tốc độ hoặc bị chặn, các tab còn lại dừng lấy việc mới và bản đó rơi về bản gốc (xem quyết định xử lý lỗi).
- Việc **đăng** lên nhóm vẫn tuần tự theo nhịp của lượt đăng (không song song), vì đăng song song nhiều nhóm cùng một tài khoản là rủi ro khoá cao.
- Ô bật viết lại chỉ bật/tắt; nhà cung cấp chỉ ở Thiết lập.
- Chỉ file mới bắt buộc qua kiểm tra kiểu; không đổi `noCheck` toàn cục.
- Chia hai đợt; đợt 1 dùng "Đăng nhập trực tiếp" cho tài khoản AI, đồng bộ cookie qua extension ở đợt 2.
