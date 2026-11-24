import { useEffect, useRef, useState } from "react";
import { api } from "@/api/endpoints";
import { useApp } from "@/app-context";
import { Alert } from "@/components/ui/alert";
import { ChannelStatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox, Field, Input, Select } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { isChannelRunning } from "@/lib/channels";
import { ChannelHeader, Muted, cardClass } from "./shared";

const QR_POLL_MS = 2000;
const QR_MAX_POLLS = 90;

export function ZaloPersonalCard() {
  const { status, textField, flagField, reloadStatus } = useApp();
  const [account, setAccount] = useState("zalo");
  const [understoodRisk, setUnderstoodRisk] = useState(false);
  const qrTimer = useRef<ReturnType<typeof setInterval>>(undefined);
  useEffect(() => () => clearInterval(qrTimer.current), []);

  const qr = status.qrByAccount ? status.qrByAccount[account] : status.qr;

  const showQr = async () => {
    if (!understoodRisk) return toast("Tick “Tôi hiểu rủi ro” trước.");
    await api.zalo.requestQr(account); toast("Đang tạo mã QR…");
    clearInterval(qrTimer.current);
    let polls = 0;
    qrTimer.current = setInterval(async () => {
      const latest = await reloadStatus().catch(() => null);
      if (isChannelRunning(latest?.channels[account]) || ++polls > QR_MAX_POLLS) clearInterval(qrTimer.current);
    }, QR_POLL_MS);
  };
  const disconnect = async () => {
    if (!confirm("Ngắt Zalo? Phải quét QR lại để nối.")) return;
    await api.zalo.disconnect(account); reloadStatus(); toast("Đã ngắt Zalo");
  };

  return (
    <Card className={cardClass}>
      <ChannelHeader color="var(--zalo)" logo="Za" name="Zalo cá nhân" labels={["Quét QR"]} beta statusBadge={<ChannelStatusBadge status={status.channels[account] || status.channels.zalo} />} />
      <Field label="Tài khoản (tối đa 3, tin về chung Hộp thư)">
        <Select value={account} onChange={(e) => setAccount(e.target.value)}><option value="zalo">Zalo 1</option><option value="zalo2">Zalo 2</option><option value="zalo3">Zalo 3</option></Select>
      </Field>
      <Alert>Kết nối không chính thức (như đăng nhập Zalo Web). Zalo có thể khoá tài khoản — nên dùng số Zalo phụ. Mở Zalo Web bằng số này sẽ làm bot ngắt.</Alert>
      <Checkbox checked={understoodRisk} onChange={(e) => setUnderstoodRisk(e.target.checked)}>Tôi hiểu rủi ro</Checkbox>
      <div className="mt-3 flex flex-wrap gap-2"><Button variant="default" onClick={showQr}>Hiện mã QR</Button><Button onClick={disconnect}>Ngắt</Button></div>
      {qr && <div><Muted className="mt-2">Mở Zalo trên điện thoại → biểu tượng QR → quét</Muted><img alt="Mã QR đăng nhập Zalo" src={qr} className="mt-2 w-[220px] max-w-full rounded-lg bg-white p-2" /></div>}
      <Checkbox className="mt-3" {...flagField("zaloReplyInGroups")}>Trả lời trong nhóm</Checkbox>
      <Field label="Trong nhóm chỉ trả lời khi tin nhắc tên"><Input placeholder="vd: em Na" {...textField("zaloMentionName")} /></Field>
    </Card>
  );
}
