import { useEffect, useState } from "react";
import { renderSVG } from "uqr";
import { api } from "@/dashboard/api";
import { ActionButton } from "@/shared/ui/action-button";
import { Button } from "@/shared/ui/button";
import { Dialog } from "@/shared/ui/dialog";
import { toast } from "@/shared/ui/toast";
import { timeOfDay } from "@/shared/lib/time";

interface Link { url: string; expiresAt: string }
const pathOf = (postId: string) => `/api/posts/${encodeURIComponent(postId)}/phone-link`;
const POLL_MS = 5000;

/** Nút hiện mã QR để mở đúng bài này trên điện thoại. `getPostId` chạy lúc bấm, nên nơi gọi có thể tạo bài khi cần. */
export function PhoneLink({ getPostId, text, label = "Gửi sang điện thoại", disabled, onReload }: { getPostId: () => Promise<string>; text?: string; label?: string; disabled?: boolean; onReload?: () => Promise<void> }) {
  const [link, setLink] = useState<(Link & { path: string }) | null>(null);
  const [open, setOpen] = useState(false);
  const create = async () => {
    const path = pathOf(await getPostId());
    setLink({ ...await api<Link>("POST", path, { content: text }), path });
    setOpen(true);
  };
  // Bấm "Đã đăng" trên điện thoại thì thẻ phía sau tự đổi.
  useEffect(() => {
    if (!open || !onReload) return;
    const timer = setInterval(() => void onReload(), POLL_MS);
    return () => clearInterval(timer);
  }, [open, onReload]);

  return (
    <>
      <ActionButton size="sm" variant="default" disabled={disabled} onAction={create}>{label}</ActionButton>
      <Dialog open={open && !!link} onClose={() => setOpen(false)} discardable label="Mở bài trên điện thoại" className="w-[min(94vw,420px)]">
        {link && (
          <div className="grid justify-items-center gap-3 text-center">
            <h3 className="m-0 text-base font-semibold">Quét bằng camera điện thoại</h3>
            <img src={`data:image/svg+xml,${encodeURIComponent(renderSVG(link.url, { border: 4 }))}`} alt="Mã QR mở bài này trên điện thoại" className="size-64 max-w-full rounded-lg border bg-white" />
            <p className="m-0 text-[13px] text-muted-foreground">Mã hết hạn lúc {timeOfDay(link.expiresAt)}. Ai có mã đều xem được bài này. Giữ máy tính và app đang chạy.</p>
            <div className="flex flex-wrap justify-center gap-1.5">
              <ActionButton size="sm" onAction={create}>Tạo mã mới</ActionButton>
              <ActionButton size="sm" variant="ghost" onAction={async () => { await api("DELETE", link.path); setOpen(false); toast("Đã hủy mã"); }}>Hủy mã</ActionButton>
              <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>Đóng</Button>
            </div>
          </div>
        )}
      </Dialog>
    </>
  );
}
