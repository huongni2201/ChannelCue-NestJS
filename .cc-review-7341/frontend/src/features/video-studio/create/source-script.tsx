import { Icon } from "../components/icons";
import { Button, Card, SectionHeader } from "../components/ui";
import type { CreateController } from "./use-create-video";

// Hook / body / CTA editor and the button that turns the script into scenes.
export function SourceScript({ c }: { c: CreateController }) {
  const { busyAction, canAiScript, isProduct, gridLabel, expectedSheets, expectedProductScenes, patchDraft, generateScript, generateStoryboard, draft } = c;
  return (
  <Card>
    <SectionHeader
      title="Nội dung & kịch bản"
      description={
        isProduct
          ? `AI xem ảnh mẫu để lên content chuẩn cho video ${draft.productDuration}s (${expectedSheets === 2 ? `2 storyboard ${gridLabel} = ${expectedProductScenes} cảnh` : `1 storyboard ${gridLabel} = ${expectedProductScenes} cảnh`}).`
          : "Chỉnh sửa dàn ý / lời thoại trước khi AI tách thành các phân cảnh 5–10 giây."
      }
      actions={
        <Button variant="outline" size="sm" disabled={busyAction === "script" || !canAiScript} onClick={generateScript}>
          <Icon name="sparkles" size={14} />
          {busyAction === "script" ? "AI đang lên content…" : isProduct ? "AI lên content từ ảnh mẫu" : "AI đề xuất kịch bản"}
        </Button>
      }
    />
    <label className="ccField">
      Câu mở (Hook)
      <textarea rows={2} value={draft.scriptHook} onChange={(e) => patchDraft({ scriptHook: e.target.value })} placeholder="Câu mở gây chú ý ngay trong những giây đầu…" />
    </label>
    <label className="ccField">
      Nội dung chính (mỗi ý xuống dòng để dễ tách cảnh)
      <textarea rows={7} value={draft.scriptBody} onChange={(e) => patchDraft({ scriptBody: e.target.value })} placeholder="Ý 1: Tình huống / mở đầu&#10;Ý 2: Trình bày chi tiết / diễn biến&#10;Ý 3: Điểm khác biệt & kết quả…" />
    </label>
    <label className="ccField">
      Lời kết & kêu gọi hành động (CTA)
      <textarea rows={2} value={draft.scriptCta} onChange={(e) => patchDraft({ scriptCta: e.target.value })} placeholder="Nhắn tin ngay để nhận tư vấn và báo giá chi tiết." />
    </label>
    <div className="stepFooter">
      <Button variant="default" disabled={busyAction === "storyboard"} onClick={generateStoryboard}>
        <Icon name="layers" size={15} />
        {busyAction === "storyboard"
          ? "Đang tạo danh sách cảnh…"
          : isProduct
            ? `Tạo storyboard ${expectedProductScenes} cảnh (${expectedSheets}× ${gridLabel})`
            : "AI tạo danh sách scene (5–10s)"}
        <Icon name="arrowRight" size={15} />
      </Button>
    </div>
  </Card>
  );
}
