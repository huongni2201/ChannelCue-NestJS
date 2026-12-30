import { Icon } from "../components/icons";
import { Alert, Button, Card, LinkButton, SectionHeader } from "../components/ui";
import { VoiceField } from "../components/voice-field";
import { rel } from "../api";
import { editMatches, finalClips } from "../storyboard";
import { FinalPostBox } from "./final-post-box";
import type { CreateController } from "./use-create-video";

/** Bước 5: Antigravity ghép các clip của Bước 4 thành một video. */
export function StepFinal({ c }: { c: CreateController }) {
  const { draft, expectedSheets, aspectClass, canEditVideo, capabilities, pipeBusy, patchDraft, startFinalEdit, stopEdit } = c;
  const edit = draft.finalEdit;
  const generating = edit?.status === "generating";
  const clips = finalClips(draft);
  const sheets = Array.from({ length: expectedSheets }, (_, i) => draft.storyboardSheets[i]);
  const file = edit && rel(`create/assets/${draft.projectId}/${edit.fileName}`);
  return (
    <Card>
      <SectionHeader
        title="Bước 5 · Ghép & dựng video"
        description={`Antigravity ghép ${expectedSheets} clip theo thứ tự, thêm giọng đọc, chữ nhấn theo câu, zoom và hiệu ứng thành một video ${draft.productDuration}s.`}
      />

      {!canEditVideo && <Alert>Máy chưa cài Antigravity (agy) nên chưa ghép được. Bạn vẫn tải được từng clip ở Bước 4.</Alert>}
      {generating && (
        <p className="ccMuted" role="status">
          Antigravity đang ghép và dựng (có thể mất 10–30 phút). Bạn có thể sang trang khác.{" "}
          <Button variant="ghost" size="sm" onClick={stopEdit}>Dừng dựng</Button>
        </p>
      )}
      {edit && !editMatches(draft) && <Alert>Clip hoặc độ phân giải đã đổi sau lượt dựng này. Dựng lại để cập nhật.</Alert>}
      {edit?.status === "error" && <Alert variant="error">{edit.error} Các clip gốc vẫn còn.</Alert>}
      {edit?.status === "ready" && (
        <div className="aiJobCol">
          <span className="aiJobLabel"><Icon name="video" size={13} /> Video hoàn chỉnh</span>
          <div className={`previewStage aiJobVideo ${aspectClass}`}>
            <video key={file} src={file} controls playsInline />
          </div>
        </div>
      )}

      {canEditVideo && <VoiceField capabilities={capabilities} value={draft.voiceId} onChange={(voiceId) => patchDraft({ voiceId })} />}
      <div className="aiJobActions">
        <Button variant={edit?.status === "ready" ? "outline" : "default"} disabled={!canEditVideo || !clips || pipeBusy || (generating && editMatches(draft))} onClick={() => void startFinalEdit(true)}>
          <Icon name="sparkles" size={14} />
          {generating && editMatches(draft) ? "Antigravity đang dựng…" : edit ? "Dựng lại" : "Ghép và dựng bằng Antigravity"}
        </Button>
        {edit?.status === "ready" && (
          <LinkButton variant="default" href={file} download={edit.fileName}>
            <Icon name="download" size={14} />
            Tải video
          </LinkButton>
        )}
        {canEditVideo && !clips && <small className="ccMuted">Cần đủ {expectedSheets} clip ở Bước 4.</small>}
      </div>

      {edit?.status === "ready" && <FinalPostBox c={c} />}

      <div className="finalClips">
        {sheets.map((sheet, i) => (
          <div key={i} className="aiJobCol">
            <span className="aiJobLabel"><Icon name="video" size={13} /> Clip {i + 1}</span>
            {sheet?.videoStatus === "ready" && sheet.videoUrl ? (
              <div className={`previewStage aiJobVideo ${aspectClass}`}>
                <video src={rel(sheet.videoUrl)} aria-label={`Clip ${i + 1}`} controls muted playsInline preload="metadata" />
              </div>
            ) : (
              <div className="aiJobSlot">
                <span>Chưa có video</span>
                <Button variant="outline" size="sm" onClick={() => patchDraft({ step: 4 })}>Về Bước 4</Button>
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="stepFooter">
        <Button variant="outline" onClick={() => patchDraft({ step: 4 })}>
          <Icon name="arrowLeft" size={15} />
          Quay lại Bước 4
        </Button>
      </div>
    </Card>
  );
}
