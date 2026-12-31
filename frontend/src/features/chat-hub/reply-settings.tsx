import { useApp } from "./context";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Checkbox, Field, Input, Select, Switch, Textarea } from "@/shared/ui/input";
import { PageShell } from "./page-shell";
import { BackgroundAiCard } from "./background-ai-card";
import { navigateTo } from "@/dashboard/navigation";
import { PromptPreviewButton } from "@/features/ai-inspector/prompt-preview";
import { profileRecord } from "@/features/ai-inspector/query";
import { getFieldId } from "@/shared/lib/field";
import { DEFAULT_FIELD_ID } from "@shared/fields";

const MODELS: [value: string, label: string][] = [
  ["deepseek-v4-flash", "deepseek-v4-flash — rẻ nhất, đủ cho tư vấn"], ["deepseek-v4.1-flash", "deepseek-v4.1-flash"],
  ["gemini-3.8-flash", "gemini-3.8-flash"], ["kimi-k3", "kimi-k3"], ["claude-sonnet-5-5", "claude-sonnet-5-5 — hay nhất, đắt hơn"],
];
const FALLBACK_MODELS = ["kimi-k3", "deepseek-v4.1-flash", "gemini-3.8-flash"];

export function ReplySettingsPage() {
  const { status, draft, textField, flagField, saveConfig, savingConfig, setBotEnabled } = useApp();
  if (!draft) return null;
  const config = status.config;
  return (
    <PageShell>
      <Card className="mt-4">
        <Switch checked={config.enabled} disabled={savingConfig} onChange={(on) => void setBotEnabled(on)}>Bot tự trả lời khách {config.enabled ? "(đang bật)" : "(đang tắt)"}</Switch>
      </Card>
      <fieldset disabled={savingConfig} className="m-0 min-w-0 border-0 p-0">
      <Card className="mt-3">
        <Field label="Bot là ai, xưng hô thế nào (ngắn gọn — càng dài càng tốn token mỗi tin)"><Textarea {...textField("persona")} /></Field>
        <Field label="Model AI"><Select {...textField("model")}>{MODELS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</Select></Field>
        <Field label={<>Hỏi nhanh — trả ngay, không tốn token. Mỗi dòng: <code>từ khoá|từ khoá khác =&gt; câu trả lời</code></>}>
          <Textarea placeholder="dia chi|o dau => Shop ở 12 Lê Lợi, Q1. Mở cửa 8h-22h." {...textField("quickReplies")} />
        </Field>
        <Field label="Giờ bot hoạt động (vd 08:00-22:00, để trống = cả ngày)"><Input {...textField("activeHours")} /></Field>
        <Field label="Câu trả lời ngoài giờ (trống = im lặng)"><Input {...textField("afterHoursReply")} /></Field>
        <Field label="Câu trả lời khi AI lỗi (trống = im lặng)"><Input {...textField("onErrorReply")} /></Field>
        <Checkbox className="mt-3" {...flagField("askOwnerWhenUnsure")}>Câu bot không biết → hỏi chủ qua Zalo/Telegram, chủ trả lời là khách nhận được</Checkbox>
        <p className="mt-2 text-[13px] text-muted-foreground">
          {config.ownerChannel?.channel
            ? <>Đang báo về: <b>{config.ownerChannel.name || config.ownerChannel.channel}</b> ({config.ownerChannel.channel}). Muốn đổi người nhận: nhắn mã <code>{config.ownerCode}</code> từ tài khoản mới tới bot. Nối nhân viên: bạn nhắn bot <code>#ma mã-nhân-viên</code> rồi gửi câu bot trả về cho người đó.</>
            : <>Chưa nối. Từ Zalo hoặc Telegram cá nhân của bạn, nhắn mã <code>{config.ownerCode}</code> tới bot (Zalo của shop hoặc bot Telegram) — bot báo "Đã nối" là xong. Trả lời khách bằng cách gõ <code>#số nội dung</code>.</>}
        </p>
        <Field label="Câu bot nói với khách trong lúc chờ chủ"><Input placeholder="Dạ câu này em xin phép kiểm tra lại rồi báo anh/chị ngay ạ." {...textField("waitingReply")} /></Field>
        <details className="mt-3">
          <summary className="cursor-pointer text-[13px] text-muted-foreground">Nâng cao</summary>
          <Field label="API key RevidAPI"><Input {...textField("apiKey")} /></Field>
          <Field label="Độ dài trả lời tối đa (token)"><Input type="number" min={600} max={2000} {...textField("maxOutputTokens")} /></Field>
          <Field label="Model dự phòng khi model chính chậm">
            <Select {...textField("fallbackModel")}><option value="">Không dùng</option>{FALLBACK_MODELS.map((model) => <option key={model}>{model}</option>)}</Select>
          </Field>
          <Field label="Chờ model chính tối đa (giây)"><Input type="number" min={8} max={90} {...textField("timeoutSeconds")} /></Field>
        </details>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button variant="default" onClick={saveConfig}>Lưu</Button>
          <PromptPreviewButton scope="chat-hub.persona" draft={{
            persona: draft.persona, model: draft.model,
            // Bot dùng hồ sơ mặc định: ở lĩnh vực khác thì để máy chủ lấy hồ sơ đã lưu của bot.
            ...(getFieldId() === DEFAULT_FIELD_ID && { businessProfile: profileRecord(config.businessProfile) }),
            ...(Number(draft.maxOutputTokens) > 0 && { maxTokens: Number(draft.maxOutputTokens) }),
          }} />
        </div>
      </Card>
      </fieldset>
      <BackgroundAiCard models={MODELS} />
      <Button className="mt-3" variant="outline" onClick={() => navigateTo("business-profile")}>Mở hồ sơ doanh nghiệp</Button>
    </PageShell>
  );
}
