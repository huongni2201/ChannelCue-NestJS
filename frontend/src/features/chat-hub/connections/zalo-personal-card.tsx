import { useEffect, useRef, useState } from "react";
import { pollUntil } from "@/shared/lib/poll-until";
import { api } from "../api";
import { useApp } from "../context";
import { Alert } from "@/shared/ui/alert";
import { ChannelStatusBadge } from "../channel-status-badge";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Checkbox, Field, Input, Select } from "@/shared/ui/input";
import { toast } from "@/shared/ui/toast";
import { isChannelRunning } from "../channels";
import { ChannelHeader, Muted, cardClass } from "./shared";

const QR_POLL_MS = 2000;
const QR_TIMEOUT_MS = 180_000;

export function ZaloPersonalCard() {
  const { status, textField, flagField, reloadStatus } = useApp();
  const [account, setAccount] = useState("zalo");
  const [understoodRisk, setUnderstoodRisk] = useState(false);
  const active = useRef<AbortController | null>(null);
  const [snapshot, setSnapshot] = useState<{ account: string; qr?: string; channel?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => () => active.current?.abort(), []);

  const changeAccount = (value: string) => {
    active.current?.abort();
    active.current = null;
    setBusy(false);
    setMessage("");
    setSnapshot(null);
    setAccount(value);
  };
  const current = snapshot?.account === account ? snapshot : null;
  const qr = current ? current.qr : status.qrByAccount ? status.qrByAccount[account] : account === "zalo" ? status.qr : undefined;
  const channel = current?.channel ?? status.channels[account];

  const showQr = async () => {
    if (!understoodRisk) return toast("Tick “Tôi hiểu rủi ro” trước.");
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setMessage("Đang tạo mã QR…");
    setSnapshot({ account });
    try {
      await api.zalo.requestQr(account);
      controller.signal.throwIfAborted();
      const result = await pollUntil({
        signal: controller.signal, intervalMs: QR_POLL_MS, timeoutMs: QR_TIMEOUT_MS,
        read: api.status.get,
        done: latest => {
          const channel = latest.channels[account];
          const qr = latest.qrByAccount ? latest.qrByAccount[account] : account === "zalo" ? latest.qr : undefined;
          setSnapshot({ account, channel, qr });
          setMessage(channel || "Đang chờ quét QR…");
          return isChannelRunning(channel) || /hết hạn|từ chối|lỗi đăng nhập/i.test(channel || "");
        },
      });
      if (controller.signal.aborted) return;
      if (!result) {
        setSnapshot({ account, channel: "Hết thời gian chờ" });
        setMessage("Hết thời gian chờ. Hãy hiện mã QR mới.");
      } else {
        await reloadStatus().then(() => { if (!controller.signal.aborted) setSnapshot(null); }).catch(() => {});
      }
    } catch (error) {
      if (!controller.signal.aborted) setMessage((error as Error).message);
    } finally {
      if (active.current === controller) { active.current = null; setBusy(false); }
    }
  };
  const disconnect = async () => {
    if (disconnecting || !confirm("Ngắt Zalo? Phải quét QR lại để nối.")) return;
    active.current?.abort();
    active.current = null;
    setBusy(true);
    setDisconnecting(true);
    try {
      await api.zalo.disconnect(account);
      setSnapshot({ account, channel: "chưa nối" });
      setMessage("");
      await reloadStatus();
      setSnapshot(null);
      toast("Đã ngắt Zalo");
    } catch (error) { setMessage((error as Error).message); }
    finally { setBusy(false); setDisconnecting(false); }
  };

  return (
    <Card className={cardClass}>
      <ChannelHeader color="var(--zalo)" logo="Za" name="Zalo cá nhân" labels={["Quét QR"]} beta statusBadge={<ChannelStatusBadge status={channel} />} />
      <Field label="Tài khoản (tối đa 3, tin về chung Hộp thư)">
        <Select value={account} disabled={busy} onChange={(e) => changeAccount(e.target.value)}><option value="zalo">Zalo 1</option><option value="zalo2">Zalo 2</option><option value="zalo3">Zalo 3</option></Select>
      </Field>
      <Alert>Kết nối không chính thức (như đăng nhập Zalo Web). Zalo có thể khoá tài khoản — nên dùng số Zalo phụ. Mở Zalo Web bằng số này sẽ làm bot ngắt.</Alert>
      <Checkbox checked={understoodRisk} onChange={(e) => setUnderstoodRisk(e.target.checked)}>Tôi hiểu rủi ro</Checkbox>
      <div className="mt-3 flex flex-wrap gap-2"><Button variant="default" disabled={busy} onClick={showQr}>Hiện mã QR</Button><Button disabled={disconnecting} onClick={disconnect}>Ngắt</Button></div>
      {message && <p role="status" className="mt-2 text-sm">{message}</p>}
      {qr && <div><Muted className="mt-2">Mở Zalo trên điện thoại → biểu tượng QR → quét</Muted><img alt="Mã QR đăng nhập Zalo" src={qr} className="mt-2 w-[220px] max-w-full rounded-lg bg-white p-2" /></div>}
      <Checkbox className="mt-3" {...flagField("zaloReplyInGroups")}>Trả lời trong nhóm</Checkbox>
      <Field label="Trong nhóm chỉ trả lời khi tin nhắc tên"><Input placeholder="vd: em Na" {...textField("zaloMentionName")} /></Field>
    </Card>
  );
}
