import { useApp } from "../context";
import { Icon } from "@/shared/ui/icons";
import { ChannelStatusBadge } from "../channel-status-badge";
import { Card } from "@/shared/ui/card";
import { Checkbox, Field, Input } from "@/shared/ui/input";
import { ChannelHeader, Muted, cardClass } from "./shared";

export function TelegramCard() {
  const { status, textField, flagField } = useApp();
  return (
    <Card className={cardClass}>
      <ChannelHeader color="var(--tg)" logo={<Icon name="send" size={20} />} name="Telegram" labels={["Dán token"]} statusBadge={<ChannelStatusBadge status={status.channels.telegram} />} />
      <Muted>Nhắn @BotFather → /newbot → dán token. Không cần gì thêm.</Muted>
      <Field label="Bot token"><Input {...textField("tgToken")} /></Field>
      <Checkbox className="mt-3" {...flagField("tgReplyInGroups")}>Trả lời trong nhóm (khi được @ hoặc nhắc tên)</Checkbox>
      <Field label="Tên gọi trong nhóm"><Input {...textField("tgMentionName")} /></Field>
    </Card>
  );
}
