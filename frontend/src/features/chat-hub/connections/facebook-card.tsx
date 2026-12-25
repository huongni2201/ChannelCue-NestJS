import { useApp } from "../context";
import { ChannelStatusBadge } from "../channel-status-badge";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Field, Input } from "@/shared/ui/input";
import type { FacebookPage } from "../types";
import { ChannelHeader, Muted, cardClass, useWebhookBase } from "./shared";

export function FacebookCard() {
  const { status, draft, textField, setField } = useApp();
  const { baseUrl, isTemporary } = useWebhookBase();
  if (!draft) return null;

  const updatePage = (index: number, field: keyof FacebookPage, value: string) =>
    setField("fbPages", draft.fbPages.map((page, i) => (i === index ? { ...page, [field]: value } : page)));

  return (
    <Card className={cardClass}>
      <ChannelHeader color="var(--fb)" logo="f" name="Fanpage" labels={["Dán token", "Messenger"]} statusBadge={<ChannelStatusBadge status={status.channels.facebook} />} />
      <Muted>Tạo app ở developers.facebook.com → thêm Messenger → nối Trang → lấy Page Access Token. Không cần xác thực domain.</Muted>
      <Muted>Trang đang dùng bot khác (Botcake, Pancake…) thì tắt đi: bên đó trả lời là bot này nghỉ cuộc đó 2 giờ. Nên tắt cả tin trả lời tự động của Meta để khách chỉ nhận một câu.</Muted>
      <Field label={<>Callback URL (dán vào Webhooks của app → đối tượng <b>Page</b> → bật <code>messages</code>, <code>messaging_postbacks</code>, <code>message_echoes</code>, <code>standby</code>. Kênh này chỉ trả lời tin nhắn; bình luận xem ở Hộp thư → Bình luận)</>}><code>{baseUrl + status.webhook.facebook}</code></Field>
      {isTemporary && <Muted>Đây là đường hầm tạm: địa chỉ đổi mỗi lần bot khởi động lại, phải dán lại vào Facebook. Dùng lâu dài: ghi <code>BACKEND_URL=https://tên-miền-của-bạn</code> vào tệp <code>.env</code> rồi khởi động lại.</Muted>}
      <Field label="Verify token"><code>{status.config.facebook.verifyToken}</code></Field>
      <Field label="App Secret (bắt buộc — để kiểm chữ ký)"><Input required placeholder="Bắt buộc. Thiếu thì không nhận được tin nào." {...textField("fbAppSecret")} /></Field>
      {draft.fbPages.map((page, index) => (
        <div key={index}>
          <Field label="Page ID"><Input value={page.id} onChange={(e) => updatePage(index, "id", e.target.value)} /></Field>
          <Field label="Tên Trang"><Input value={page.name} onChange={(e) => updatePage(index, "name", e.target.value)} /></Field>
          <Field label="Page Access Token"><Input value={page.token} onChange={(e) => updatePage(index, "token", e.target.value)} /></Field>
        </div>
      ))}
      <div className="mt-3"><Button onClick={() => setField("fbPages", [...draft.fbPages, { id: "", name: "", token: "" }])}>+ Thêm Trang</Button></div>
    </Card>
  );
}
