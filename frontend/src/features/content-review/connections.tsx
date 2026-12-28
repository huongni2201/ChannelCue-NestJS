import { useRemote } from "@/shared/lib/use-remote";
import { Alert } from "@/shared/ui/alert";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Checkbox } from "@/shared/ui/input";
import { toast } from "@/shared/ui/toast";
import { AI_LABELS, REVIEW_AIS, type Confirmations, type ReviewAI } from "@shared/content-review";
import { readConnections, saveConfirmations } from "./api";

/** Điều app không tự đọc được từ tài khoản: chủ kênh tự kiểm rồi đánh dấu. */
const CONFIRM: Record<ReviewAI, [keyof Confirmations, string]> = {
  chatgpt: ["codexNoCredit", "Tôi đã kiểm: số dư credit ChatGPT bằng 0 và đã tắt tự nạp"],
  agy: ["agyNoCredits", "Tôi đã tắt Use AI Credits của Antigravity"],
  claude: ["claudeNoUsageCredits", "Tôi đã tắt Usage credits của Claude"],
};

export function Connections() {
  const remote = useRemote(readConnections);
  const confirm = async (key: keyof Confirmations, value: boolean) => {
    try { remote.replace(await saveConfirmations({ [key]: value })); } catch (e) { toast((e as Error).message); }
  };
  return (
    <Card className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="m-0 text-sm font-semibold">Kết nối AI</h3>
        <Button size="sm" variant="ghost" disabled={remote.loading} onClick={remote.reload}>Kiểm lại</Button>
      </div>
      {remote.error && <Alert variant="error">{remote.error}</Alert>}
      {!remote.data && !remote.error && <p className="m-0 text-sm text-muted-foreground">Đang kiểm, không gửi prompt nào…</p>}
      {remote.data && REVIEW_AIS.map((ai) => {
        const { ready, problem } = remote.data!.ais[ai];
        const [key, label] = CONFIRM[ai];
        return (
          <div key={ai} className="grid gap-1">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <b>{AI_LABELS[ai]}</b>
              <Badge variant={ready ? "ok" : "warn"}>{ready ? "Sẵn sàng" : "Chưa dùng được"}</Badge>
              {problem && <span className="min-w-0 break-words text-muted-foreground">{problem}</span>}
            </div>
            <Checkbox className="items-start text-[13px] text-muted-foreground" checked={remote.data!.confirmations[key]} onChange={(e) => confirm(key, e.target.checked)}>{label}</Checkbox>
          </div>
        );
      })}
      <p className="m-0 text-xs text-muted-foreground">AI chưa dùng được vẫn làm tay được: sao chép lời gửi, dán câu trả lời vào phiên.</p>
    </Card>
  );
}
