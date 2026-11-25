import { useApp } from "@/app-context";
import { ChannelStatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/input";
import type { FacebookPage } from "@/lib/types";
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
      <Field label={<>Callback URL (dán vào Webhooks của app → đối tượng <b>Page</b> → bật <code>messages</code>, <code>messaging_postbacks</code>; muốn trả lời bình luận bật thêm <code>feed</code>)</>}><code>{baseUrl + status.webhook.facebook}</code></Field>
      {isTemporary && <Muted>Đây là đường hầm tạm: địa chỉ đổi mỗi lần bot khởi động lại, phải dán lại vào Facebook. Dùng lâu dài: đặt tên miền riêng ở mục Zalo OA → bước 3 (dùng chung cho Facebook).</Muted>}
      <Field label="Verify token"><code>{status.config.facebook.verifyToken}</code></Field>
      <Field label="App Secret (bắt buộc để nhận tin qua webhook)"><Input placeholder="Chưa nhập thì webhook từ chối mọi tin" {...textField("fbAppSecret")} /></Field>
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
