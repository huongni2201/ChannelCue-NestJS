import { useApp } from "@/app-context";
import { Card } from "@/components/ui/card";
import { Field } from "@/components/ui/input";
import { ChannelHeader, Muted, cardClass, useWebhookBase } from "./shared";

export function WooCommerceCard() {
  const { status } = useApp();
  const { baseUrl } = useWebhookBase();
  return (
    <Card className={cardClass}>
      <ChannelHeader color="#7f54b3" logo="W" name="Đơn website (WooCommerce)" labels={["Tự động", "Đơn hàng"]} />
      <Muted>Khách đặt trên website → đơn hiện ngay trong Đơn bán hàng (trạng thái chờ duyệt). Vào WordPress → WooCommerce → Cài đặt → Nâng cao → Webhooks → Thêm: Trạng thái <b>Hoạt động</b>, Chủ đề <b>Order created</b> (thêm một webhook nữa <b>Order updated</b> để nhận huỷ/thanh toán), dán hai dòng dưới.</Muted>
      <Field label="Delivery URL"><code>{baseUrl + status.webhook.woocommerce}</code></Field>
      <Field label="Secret"><code>{status.config.woocommerce?.secret || ""}</code></Field>
    </Card>
  );
}
