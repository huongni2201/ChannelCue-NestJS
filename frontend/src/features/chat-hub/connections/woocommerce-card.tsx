import { useApp } from "../context";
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
      <CatchUpStatus />
    </Card>
  );
}

function CatchUpStatus() {
  const catchUp = useApp().status.wooCatchUp;
  if (!catchUp?.on) return <Muted className="mt-3">Kéo bù đơn đang <b>tắt</b>: đơn đặt lúc app không chạy có thể bị mất.</Muted>;
  if (catchUp.error) return <p role="alert" className="mt-3 text-[13px] text-destructive">{catchUp.error}</p>;
  return <Muted className="mt-3">Kéo bù đơn đang <b>bật</b>. {catchUp.syncedAt ? "Lần gần nhất lúc " + new Date(catchUp.syncedAt).toLocaleString("vi-VN") : "Chưa chạy lần nào."}</Muted>;
}
