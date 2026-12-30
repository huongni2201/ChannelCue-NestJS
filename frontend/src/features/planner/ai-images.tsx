import { useState } from "react";
import { api } from "@/dashboard/api";
import { Button } from "@/shared/ui/button";
import { toast } from "@/shared/ui/toast";

/** Nút nhờ AI tạo 1 hoặc 4 ảnh cho bài chờ duyệt; máy chủ tạo nền nên chỉ báo đã nhận. */
export function AiImages({ postId, content, making, counts = [1, 4], onStarted }: { postId: string; content: string; making?: boolean; counts?: (1 | 4)[]; onStarted: () => void }) {
  const [busy, setBusy] = useState(false);
  if (making) return <p role="status" className="m-0 text-[13px] text-muted-foreground">AI đang tạo ảnh cho bài này, mỗi ảnh có thể mất vài phút. Xong ảnh mới duyệt được.</p>;
  const start = async (count: 1 | 4) => {
    setBusy(true);
    try { await api("POST", `/api/posts/${encodeURIComponent(postId)}/images`, { count, content }); onStarted(); }
    catch (e) { toast((e as Error).message); }
    finally { setBusy(false); }
  };
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-[13px] text-muted-foreground">Bài chưa có ảnh:
      {counts.map((count) => <Button key={count} size="sm" disabled={busy} onClick={() => start(count)}>Tạo {count} ảnh AI</Button>)}
    </div>
  );
}
