import { useApp } from "../context";
import { Icon } from "@/shared/ui/icons";
import { formatDateTime } from "../format";
import { Card } from "@/shared/ui/card";
import { Field, Input } from "@/shared/ui/input";
import { ChannelHeader, Muted, cardClass, useWebhookBase } from "./shared";

export function WebsiteCard() {
  const { status, textField } = useApp();
  const { baseUrl, isTemporary } = useWebhookBase();
  return (
    <Card className={cardClass}>
      <ChannelHeader color="var(--web)" logo={<Icon name="message" size={20} />} name="Website" labels={["Dán 1 dòng"]} />
      <Muted>Khung chat nổi ở góc website của bạn. Dán dòng dưới vào trước thẻ <code>&lt;/body&gt;</code> (WordPress: plugin "Insert Headers and Footers"). Tin khách về Hộp thư như các kênh khác.</Muted>
      <code className="mt-3 block select-all rounded-lg p-2">{`<script src="${baseUrl}/chat-hub/web/widget.js" async></script>`}</code>
      {isTemporary && <Muted>Đang là đường hầm tạm — địa chỉ đổi khi bot khởi động lại. Gắn tên miền riêng để dùng lâu dài.</Muted>}
      <Muted className="mt-3">{status.webReceivedAt ? "Tin khách gần nhất lúc " + formatDateTime(status.webReceivedAt) : "Chưa nhận tin nào từ khung chat."}</Muted>
      <Field label="Tên hiện trên khung"><Input {...textField("widgetName")} /></Field>
      <Field label="Màu"><Input type="color" className="h-10 p-1" {...textField("widgetColor")} /></Field>
      <Field label="Câu chào"><Input {...textField("widgetGreeting")} /></Field>
    </Card>
  );
}
