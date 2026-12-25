import { useApp } from "../context";
import { formatDateTime } from "../format";
import { Card } from "@/shared/ui/card";
import { Field, Input } from "@/shared/ui/input";
import { ChannelHeader, Muted, cardClass, useWebhookBase } from "./shared";

export function WooCommerceCard() {
  const { status, textField } = useApp();
  const { baseUrl } = useWebhookBase();
  return (
    <Card className={cardClass}>
      <ChannelHeader color="#7f54b3" logo="W" name="Đơn website (WooCommerce)" labels={["Tự động", "Đơn hàng"]} />
      <Muted>Khách đặt trên website → đơn hiện ngay trong Đơn bán hàng (trạng thái chờ duyệt). Vào WordPress → WooCommerce → Cài đặt → Nâng cao → Webhooks → Thêm: Trạng thái <b>Hoạt động</b>, Chủ đề <b>Order created</b> (thêm một webhook nữa <b>Order updated</b> để nhận huỷ/thanh toán), dán hai dòng dưới.</Muted>
      <Field label="Delivery URL"><code>{baseUrl + status.webhook.woocommerce}</code></Field>
      <Field label="Secret"><code>{status.config.woocommerce?.secret || ""}</code></Field>
      <Muted className="mt-3">Kéo bù đơn bị lỡ (không bắt buộc): vào WooCommerce → Cài đặt → Nâng cao → REST API → Thêm khoá, quyền <b>Chỉ đọc</b>, dán vào đây rồi bấm Lưu kết nối. App sẽ tự kéo đơn khi mở và mỗi 15 phút.</Muted>
      <Field label="Địa chỉ cửa hàng"><Input placeholder="https://cuahang.vn" {...textField("wooUrl")} /></Field>
      <Field label="Consumer key"><Input autoComplete="off" {...textField("wooKey")} /></Field>
      <Field label="Consumer secret"><Input autoComplete="off" {...textField("wooSecret")} /></Field>
      <WebhookStatus />
      <CatchUpStatus />
    </Card>
  );
}

// Quá chừng này không có sự kiện thì nhắc kiểm tra: Woo tự tắt webhook sau 5 lần giao lỗi.
const QUIET_WARNING_MS = 3 * 86400e3;

function WebhookStatus() {
  const woo = useApp().status.woo;
  if (!woo) return null;
  const quiet = woo.receivedAt > 0 && Date.now() - woo.receivedAt > QUIET_WARNING_MS;
  return (
    <>
      <Muted className="mt-3">{woo.receivedAt ? "Sự kiện đơn gần nhất lúc " + formatDateTime(woo.receivedAt) : "Chưa nhận sự kiện nào từ webhook."}</Muted>
      {quiet && <p role="alert" className="mt-1 text-[13px] text-destructive">Đã hơn 3 ngày không nhận sự kiện nào. Nếu shop vẫn có đơn, kiểm tra webhook trong WordPress còn <b>Hoạt động</b> và đúng Delivery URL.</p>}
      {woo.rejectedAt > woo.receivedAt && <p role="alert" className="mt-1 text-[13px] text-destructive">Lần gọi gần nhất lúc {formatDateTime(woo.rejectedAt)} bị từ chối vì sai chữ ký. Kiểm tra lại Secret.</p>}
    </>
  );
}

function CatchUpStatus() {
  const catchUp = useApp().status.woo;
  if (!catchUp?.on) return <Muted className="mt-3">Kéo bù đơn đang <b>tắt</b>: đơn đặt lúc app không chạy có thể bị mất.</Muted>;
  if (catchUp.error) return <p role="alert" className="mt-3 text-[13px] text-destructive">{catchUp.error}</p>;
  return <Muted className="mt-3">Kéo bù đơn đang <b>bật</b>. {catchUp.syncedAt ? "Lần gần nhất lúc " + formatDateTime(catchUp.syncedAt) : "Chưa chạy lần nào."}</Muted>;
}
