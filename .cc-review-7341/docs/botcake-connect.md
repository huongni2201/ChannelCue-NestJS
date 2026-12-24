# Liên kết Botcake với ChannelCue: chạy thử bước 0

Làm theo [plan tích hợp](superpowers/plans/2026-12-23-botcake-chat-hub.md). Hướng dẫn này nối Botcake với một **endpoint thử** trên máy bạn, chưa nối ChannelCue. Kết quả thử quyết định có làm tiếp bước 1–3 được không.

Chỉ dùng Fanpage thử và tài khoản Facebook của người được cấp quyền thử. Không thử trên khách thật.

## Docs Botcake nói gì (đọc ngày 2026-12-23)

| Điểm | Theo docs | Phải thử |
| --- | --- | --- |
| Gọi server ngoài | Thẻ [JSON API](https://docs.pancake.biz/botcake/st-f3/st-p3/st-s1?lang=vi): GET, POST, DELETE, header tự đặt, body JSON | Gói Free có thẻ này không |
| Thời hạn | API phải trả trong khoảng 30 giây | Số đo thật, có gọi lại không |
| Cách nhận câu trả lời | Thẻ JSON API lưu trường trong response vào Custom Field, khối văn bản sau mới gửi | Khi lỗi, khối sau có gửi giá trị cũ không |
| Phản hồi động | [Dynamic block](https://docs.pancake.biz/botcake/st-f7/st-p1?lang=vi): `version: "v2"`, `content.messages` | Giao diện có khối này không (trang thành phần tin nhắn chỉ liệt kê JSON API) |
| Biến gửi đi | `user.id`, `user.full_name`, `user.first_name`... và custom field | **Không thấy biến nội dung tin nhắn hay ID tin** |
| Xác thực | Không có chữ ký, chỉ có header tự đặt | Header có đến nơi không |

Hai dòng in đậm và "gửi giá trị cũ" là chỗ có thể làm dừng cả phương án.

## 1. Chạy endpoint thử

Mở terminal 1 tại gốc repo:

```powershell
node tools/botcake-probe.mjs
```

Terminal in dòng `X-Probe-Key: ...`. Giữ lại để dán vào Botcake. Khóa đổi mỗi lần chạy.

Mở terminal 2 để tạo địa chỉ HTTPS tạm:

```powershell
cloudflared tunnel --url http://127.0.0.1:8787
```

Lấy địa chỉ dạng `https://xxx.trycloudflare.com`. URL dùng trong Botcake là:

```text
https://xxx.trycloudflare.com/webhook/botcake
```

Endpoint chỉ nhận `POST` đúng đường dẫn này, đúng khóa. Tắt cả hai terminal sau khi thử.

Nếu địa chỉ `trycloudflare.com` vẫn báo không phân giải được sau vài phút, và máy đã đăng nhập Tailscale, dùng Funnel thay ở terminal 2:

```powershell
tailscale funnel 8787
```

Lần đầu có thể phải mở liên kết nó in ra để bật Funnel. URL trong Botcake là địa chỉ `https://<máy>.<tailnet>.ts.net` nó in ra, thêm `/webhook/botcake`. Địa chỉ này không đổi giữa các lần chạy. Tên máy và tailnet sẽ xuất hiện công khai trong nhật ký chứng chỉ. `Ctrl+C` để tắt.

### Gắn tên miền riêng (không bắt buộc để thử)

Cần một tên miền đang dùng nameserver của Cloudflare (gói miễn phí là đủ). Nếu miền đang ở nơi khác, đổi nameserver sẽ ảnh hưởng mọi bản ghi DNS, kể cả email.

```powershell
cloudflared tunnel login
```

```powershell
cloudflared tunnel create botcake
```

```powershell
cloudflared tunnel route dns botcake botcake.<miền-của-bạn>
```

Tạo tệp `%USERPROFILE%\.cloudflared\botcake.yml`. Đừng đặt tên `config.yml`, vì tệp mặc định làm hỏng tunnel tạm mà ChannelCue đang dùng. Lấy UUID và đường dẫn credentials từ kết quả lệnh `create`.

```yaml
tunnel: <UUID>
credentials-file: C:\Users\<bạn>\.cloudflared\<UUID>.json
ingress:
  - hostname: botcake.<miền-của-bạn>
    path: ^/webhook/botcake$
    service: http://127.0.0.1:8787
  - service: http_status:404
```

```powershell
cloudflared tunnel --config "$env:USERPROFILE\.cloudflared\botcake.yml" run botcake
```

URL trong Botcake: `https://botcake.<miền-của-bạn>/webhook/botcake`. Chỉ đường dẫn này được chuyển tiếp, đúng yêu cầu của plan khi chạy thật.

## 2. Nối Fanpage thử vào Botcake

1. Vào [botcake.io](https://botcake.io), đăng nhập bằng Facebook.
2. Cấp quyền **chỉ cho Page thử**, rồi chọn Page đó.
3. Trong Automation, tắt **Tin nhắn mở đầu**, **Tin nhắn mặc định**, mọi từ khóa và quy luật khác. Mục đích: không luồng nào khác trả lời cùng tin.
4. Nếu Page dùng thêm app khác (Pancake, chatbot khác, hoặc kênh Facebook của ChannelCue), tắt tự trả lời ở đó. Nếu gặp lỗi `#10 ... another app is controlling this thread`, xem [Giao thức chuyển giao](https://docs.pancake.biz/botcake/st-f7/st-p3?lang=vi).

## 3. Tạo luồng thử

1. **Cấu hình → Custom Field**: tạo `cc_status` và `cc_reply` (kiểu văn bản).
2. **Luồng tin nhắn** → tạo luồng `cc-test`.
3. Trong block → **+ Thêm nội dung** → chọn **JSON API** → bấm vào thẻ để cấu hình.
   - Method: `POST`
   - URL: URL ở mục 1
   - Headers: `Content-Type` = `application/json`, `X-Probe-Key` = khóa ở terminal 1
   - Body:

     ```json
     {
       "user_id": "{{user.id}}",
       "name": "{{user.full_name}}",
       "text": "",
       "message_id": ""
     }
     ```

   - Mở danh sách chèn biến. Tìm biến **tin nhắn cuối** và **ID tin nhắn**. Có thì chèn vào `text`, `message_id`. Không có thì để rỗng và chụp lại danh sách biến.
   - Lưu response: `status` → `cc_status`, `reply` → `cc_reply`.
4. Bấm **Gửi** trong thẻ. Terminal 1 phải hiện `khóa=đúng`, Response Preview phải có `reply`. Lúc bấm thử, biến có thể chưa được thay.
5. Sau thẻ JSON API, thêm điều kiện `cc_status` là `ok` → khối văn bản chỉ chứa `{{user.cc_reply}}`. Nhánh còn lại để trống.
6. Nếu có hành động xóa giá trị custom field, ghi nhận nhưng **chưa dùng**. Thử ca lỗi 5xx trước để biết Botcake tự xử lý giá trị cũ ra sao.
7. **Automation → Từ khoá → Thêm mới**: kiểu "Nội dung bắt đầu với", từ khóa `cctest`, hành động gửi luồng `cc-test`, bật kích hoạt.

Nếu danh sách thẻ có **Dynamic block** (hoặc "nội dung động"), tạo thêm luồng `cc-dyn` dùng cùng URL và header, từ khóa `ccdyn`. Endpoint trả sẵn định dạng v2.

## 4. Chạy các ca thử

Đổi ca bằng cách thêm query vào URL trong thẻ, rồi lưu. Sau mỗi ca, nhắn `cctest` từ Messenger.

| # | Ca | Query | Ghi lại |
| --- | --- | --- | --- |
| 1 | Bình thường | (không) | Messenger hiện đúng mã ở terminal |
| 2 | Im lặng | `?mode=silent` | Messenger không nhận gì |
| 3 | Lỗi 5xx | `?mode=error` | Không nhận gì. **Nếu nhận lại mã của ca 1 là giá trị cũ bị gửi** |
| 4 | Mất kết nối | `?mode=drop` | Như ca 3 |
| 5 | Chậm | `?s=10`, `?s=20`, `?s=35`, `?s=60` | Tới mức nào thì mất câu, dòng `BÊN GỌI NGẮT` sau bao nhiêu ms, có gửi muộn không |
| 6 | Gọi lại | xem log ca 3–5 | Một tin sinh mấy dòng `#` |
| 7 | Hai khách | (không) | Vân tay `user_id` khác nhau |
| 8 | Hai tin giống nhau | (không) | Vân tay `message_id` có khác nhau, `text` có giống nhau |
| 9 | Tắt endpoint | tắt terminal 1, nhắn, bật lại | Không tự gửi, không gửi bù. Khóa và vân tay đổi sau khi bật lại |
| 10 | Người tiếp quản | `?s=20` | Trong 20 giây, nhân viên trả lời tay ở hộp thư Page. Bot có còn gửi không. Có nút tạm dừng bot cho hội thoại không |

Ca 2–4 chạy ngay sau một ca 1 thành công, để `cc_reply` đang có giá trị cũ.

## 5. Quyết định

| Kết quả | Làm gì |
| --- | --- |
| Có nội dung tin, có ID tin ổn định, lỗi thì im lặng, chờ đủ lâu | Làm bước 1–3 của plan |
| Không có nội dung tin | Dừng. Botcake không đưa được câu hỏi sang ChannelCue |
| Không có ID tin | Dừng trước khi mở cho khách. Plan yêu cầu định danh tin đáng tin cậy để chống trả lời kép |
| Lỗi vẫn gửi giá trị cũ | Thêm bước xóa custom field trước thẻ JSON API, chạy lại ca 3–5. Vẫn gửi thì dừng |
| Gói Free không có JSON API | Xem [bảng giá](https://botcake.io/vi/pricing), quyết định chi phí |

## Gửi lại cho tôi

- Toàn bộ log terminal 1 (chỉ có tên header, cấu trúc và vân tay, không có giá trị).
- Kết quả 10 ca.
- Ảnh danh sách chèn biến và danh sách thẻ nội dung.

Không gửi khóa, token hay dữ liệu khách.
