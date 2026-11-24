import { useApp } from "@/app-context";
import { Alert } from "@/components/ui/alert";
import { Badge, ChannelStatusBadge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Field, Input, Textarea } from "@/components/ui/input";
import { CustomDomainSetup } from "./custom-domain";
import { ChannelHeader, Muted, cardClass, useWebhookBase } from "./shared";

const fieldGrid = "grid grid-cols-[repeat(auto-fit,minmax(min(240px,100%),1fr))] gap-x-3.5";

function DomainModeChip() {
  const { status } = useApp();
  const domain = status.customDomain || {};
  const label = domain.name ? "tên miền riêng" : status.webhook.origin ? "đường hầm tạm" : "chưa có";
  return <Badge variant={domain.name ? "ok" : "default"}>{label}</Badge>;
}

export function ZaloOaCard() {
  const { status, textField } = useApp();
  const { baseUrl, isTemporary } = useWebhookBase();
  return (
    <Card className="col-span-full p-[18px]">
      <ChannelHeader color="var(--oa)" logo="OA" name="Zalo OA" labels={["Chính thức", "Doanh nghiệp"]} statusBadge={<ChannelStatusBadge status={status.channels.zaloOA} />} />
      <Muted>Kênh chính thức cho doanh nghiệp. Zalo chỉ cho OA gửi tin tư vấn qua API khi OA <b>đã mua gói dịch vụ</b> (zalo.cloud/oa/pricing) — chưa có gói thì bot vẫn nhận tin về Hộp thư, còn trả lời thì làm tay ở oa.zalo.me.</Muted>
      {status.oaError && <Alert variant="error">{status.oaError}</Alert>}
      <ol className="mt-3 grid list-decimal gap-4 pl-[22px] marker:font-bold marker:text-primary">
        <li><b>Khoá ứng dụng</b> — tạo ứng dụng ở developers.zalo.me và liên kết OA.
          <div className={fieldGrid}>
            <Field label="App ID"><Input autoComplete="off" {...textField("oaAppId")} /></Field>
            <Field label={<>Khóa bí mật của ứng dụng <span title="Ở Thiết lập chung — không phải OA Secret Key ở trang Webhook">ⓘ</span></>}><Input autoComplete="off" {...textField("oaAppSecret")} /></Field>
            <Field label={<>OA Secret Key <span title="Ở trang Webhook của ứng dụng Zalo — dùng để chặn tin giả gửi vào bot">ⓘ</span></>}><Input autoComplete="off" placeholder="Chưa nhập thì ai cũng gửi tin giả được" {...textField("oaWebhookSecret")} /></Field>
          </div>
          <Field label="Refresh token — tạo ở API Explorer, chọn đúng ứng dụng, loại OA Access Token (mỗi mã dùng một lần)"><Input autoComplete="off" {...textField("oaRefreshToken")} /></Field>
        </li>
        <li><b>Webhook</b> — dán vào ứng dụng Zalo, bật sự kiện <code>user_send_text</code> và <code>oa_send_text</code>.
          <p className="my-2"><code>{baseUrl + status.webhook.zaloOA}</code> <DomainModeChip /></p>
          {isTemporary && <Muted>Đây là đường hầm tạm: địa chỉ đổi mỗi lần bot khởi động lại, phải xác thực và dán webhook lại. Dùng lâu dài nên đặt tên miền riêng ở bước 3.</Muted>}
        </li>
        <li><b>Xác thực domain</b> — Zalo chỉ gửi webhook tới domain đã xác thực.
          <CustomDomainSetup />
          <Muted className="mt-2">Ứng dụng Zalo → Xác thực domain → nhập domain của webhook ở bước 2 → chọn <b>thẻ meta</b> → dán thẻ Zalo đưa vào ô dưới → Lưu → bấm Xác thực bên Zalo. Chọn <b>tệp HTML</b> thì điền thêm tên tệp.</Muted>
          <div className={fieldGrid}>
            <Field label="Thẻ meta / nội dung tệp xác thực"><Textarea rows={2} className="min-h-11" {...textField("oaVerifyContent")} /></Field>
            <Field label="Tên tệp HTML (chỉ khi chọn cách tệp)"><Input placeholder="zalo_verifierABC123.html" {...textField("oaVerifyFileName")} /></Field>
          </div>
        </li>
      </ol>
    </Card>
  );
}
