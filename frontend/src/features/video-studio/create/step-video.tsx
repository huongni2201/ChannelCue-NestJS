import { Icon } from "../components/icons";
import { Alert, Button, Card, cn, LinkButton, SectionHeader } from "../components/ui";
import { countWords, maxWords, tooManyWords } from "../../../../../shared/video-script.ts";
import { rel } from "../api";
import { statusBadge } from "./status-badge";
import { CopyPromptButton } from "./copy-prompt";
import { sheetVideoBody } from "./generation-workflows";
import type { CreateController } from "./use-create-video";

export function StepVideo({ c }: { c: CreateController }) {
  const {
    cancelBatchRef, canAiVideo, gridLabel, scenesPerSheet, expectedSheets,
    patchDraft, generateSheetVideo, runSheets, pipeBusy, aspectClass, draft, videoBrowserAi, stopEdit,
    canEditVideo, editSheetVideo, videoUploadRef, uploadSheetTargetRef,
  } = c;
  return (
    <Card>
      <SectionHeader
        title="Bước 4 · Video AI"
        description={`Gửi prompt video của ${draft.scenes.length} cảnh kèm ảnh storyboard ${gridLabel} cho AI video${videoBrowserAi?.providerLabel ? ` (${videoBrowserAi.providerLabel})` : ""} (mục tiêu ${draft.productDuration}s). ${canEditVideo ? "Có video về, Antigravity tự dựng lại: thêm giọng đọc và phụ đề." : "AI làm luôn giọng đọc, phụ đề và nhạc."}${expectedSheets > 1 ? ` Kết quả là ${expectedSheets} clip rời, ghép theo thứ tự bảng.` : ""}`}
      />

      <div className="aiJobList">
          {Array.from({ length: expectedSheets }, (_, idx) => {
            const sheetIndex = idx;
            const sheet = draft.storyboardSheets[sheetIndex] || { sheetIndex, status: "idle" as const };
            const part = draft.scenes.slice(sheetIndex * scenesPerSheet, (sheetIndex + 1) * scenesPerSheet);
            const partSec = Number(part.reduce((sum, sc) => sum + (Number(sc.duration) || 0), 0).toFixed(1));
            const words = countWords(...part.map((sc) => sc.narration));
            const generating = sheet.videoStatus === "generating";
            const state = generating ? "run" : sheet.videoStatus === "ready" ? "done" : sheet.videoStatus === "error" ? "err" : "idle";
            const provider = videoBrowserAi?.providerLabel || "AI video";
            return (
              <section key={sheetIndex} className={cn("aiJob", `isState-${state}`)} aria-label={`Video AI bảng ${sheetIndex + 1}`}>
                <header className="aiJobHead">
                  <div className="sceneTitleGroup">
                    <strong className="ccH3">Bảng {sheetIndex + 1} · cảnh {sheetIndex * scenesPerSheet + 1}–{sheetIndex * scenesPerSheet + part.length}</strong>
                    {statusBadge(sheet.videoStatus === "generating" ? "preparing" : sheet.videoStatus,"Đã có video", "Chưa tạo")}
                  </div>
                  <span className="ccMuted">{provider} · ~{partSec}s</span>
                </header>

                <div className="aiJobFlow">
                  <div className="aiJobCol">
                    <span className="aiJobLabel"><Icon name="image" size={13} /> Ảnh tham chiếu</span>
                    {sheet.url
                      ? <img className="aiJobRef" src={rel(sheet.url)} alt={`Storyboard ${gridLabel} bảng ${sheetIndex + 1}`} />
                      : (
                        <div className="aiJobSlot">
                          <Icon name="grid" size={22} />
                          <span>Chưa có ảnh storyboard {gridLabel}</span>
                          <Button variant="outline" size="sm" onClick={() => patchDraft({ step: 3 })}>Về Bước 3 để tạo</Button>
                        </div>
                      )}
                  </div>

                  <div className="aiJobArrow" aria-hidden="true">
                    <Icon name="arrowRight" size={18} />
                    <small>{provider}</small>
                  </div>

                  <div className="aiJobCol">
                    <span className="aiJobLabel"><Icon name="video" size={13} /> Video AI trả về</span>
                    {sheet.videoUrl && !generating ? (
                      <div className={`previewStage aiJobVideo ${aspectClass}`}>
                        <video key={sheet.videoUrl} src={rel(sheet.videoUrl)} controls playsInline />
                      </div>
                    ) : (
                      <div className={cn("aiJobSlot", generating && "isBusy")} role={generating ? "status" : undefined}>
                        <Icon name={generating ? "sparkles" : "film"} size={22} />
                        <span>{generating ? "AI đang tạo video…" : "Video sẽ hiện ở đây"}</span>
                        <small>{generating ? "Có thể mất vài phút, giữ nguyên trang này." : "Bấm gửi để AI tạo từ prompt + ảnh bên trái."}</small>
                      </div>
                    )}
                  </div>
                </div>

                <details className="aiJobPrompt">
                  <summary>Cảnh gửi đi ({part.length} cảnh)</summary>
                  <ol>
                    {part.map((sc, i) => (
                      <li key={sc.id}><b>C{sheetIndex * scenesPerSheet + i + 1} · {sc.duration}s</b> {sc.motionPrompt || sc.visualPrompt}</li>
                    ))}
                  </ol>
                </details>

                {sheet.editStatus === "generating" && (
                  <p className="ccMuted" role="status">
                    Antigravity đang dựng lại (10–30 phút).{" "}
                    <Button variant="ghost" size="sm" onClick={() => stopEdit(sheet.editJobId!)}>Dừng dựng</Button>
                  </p>
                )}
                {sheet.editStatus === "error" && <Alert variant="error">{sheet.editError} Dùng video gốc ở trên.</Alert>}
                {sheet.editStatus === "ready" && sheet.editFileName && (
                  <div className="aiJobCol">
                    <span className="aiJobLabel"><Icon name="video" size={13} /> Bản đã dựng</span>
                    <div className={`previewStage aiJobVideo ${aspectClass}`}>
                      <video src={rel(`create/assets/${draft.projectId}/${sheet.editFileName}`)} controls playsInline />
                    </div>
                    <LinkButton variant="outline" size="sm" href={rel(`create/assets/${draft.projectId}/${sheet.editFileName}`)} download={sheet.editFileName}>
                      <Icon name="download" size={14} />
                      Tải bản đã dựng
                    </LinkButton>
                  </div>
                )}

                {tooManyWords(words, partSec, draft.language) && (
                  <Alert>Lời của clip này dài {words} chữ, {partSec}s chỉ đọc kịp khoảng {maxWords(partSec, draft.language)} chữ. Rút gọn ở Bước 2 trước khi gửi.</Alert>
                )}
                {sheet.videoError && <Alert variant="error">Lỗi video Bảng {sheetIndex + 1}: {sheet.videoError}</Alert>}

                <div className="aiJobActions">
                  <Button
                    variant={sheet.videoUrl ? "outline" : "default"}
                    disabled={!canAiVideo || !sheet.fileName || pipeBusy || sheet.videoStatus === "generating"}
                    onClick={() => void generateSheetVideo(sheetIndex)}
                  >
                    <Icon name={sheet.videoUrl ? "play" : "sparkles"} size={14} />
                    {generating ? "AI đang tạo video…" : sheet.videoUrl ? "Tạo lại video AI" : "Gửi prompt + ảnh cho AI video"}
                  </Button>
                  {sheet.videoFileName && !generating && (
                    <Button
                      variant="outline"
                      disabled={!canEditVideo || !part.length || pipeBusy || sheet.editStatus === "generating"}
                      onClick={() => void editSheetVideo(sheetIndex)}
                    >
                      <Icon name="sparkles" size={14} />
                      {sheet.editStatus === "generating" ? "Antigravity đang dựng…" : "Dựng lại bằng Antigravity"}
                    </Button>
                  )}
                  <Button
                    variant="outline"
                    disabled={pipeBusy || generating}
                    onClick={() => {
                      uploadSheetTargetRef.current = sheetIndex;
                      videoUploadRef.current?.click();
                    }}
                  >
                    <Icon name="upload" size={14} />
                    Tải lên video AI có sẵn
                  </Button>
                  <CopyPromptButton kind="sheet" body={() => sheetVideoBody(draft, sheetIndex)} disabled={!part.length} />
                  {sheet.videoUrl && !generating && (
                    <LinkButton variant="outline" size="sm" href={rel(sheet.videoUrl)} download={sheet.videoFileName}>
                      <Icon name="download" size={14} />
                      Tải video
                    </LinkButton>
                  )}
                  {!canAiVideo && <small className="ccMuted">Chưa cấu hình Browser AI video ở Cài đặt.</small>}
                  {!canEditVideo && sheet.videoFileName && <small className="ccMuted">Máy chưa cài Antigravity nên chưa dựng lại được.</small>}
                </div>
              </section>
            );
          })}
          {expectedSheets > 1 && (
            <Button variant="outline" disabled={!canAiVideo || pipeBusy || !Array.from({ length: expectedSheets }, (_, i) => draft.storyboardSheets[i]).every((sh) => sh?.fileName)} onClick={() => { cancelBatchRef.current = false; void runSheets("video", false); }}>
              <Icon name="sparkles" size={14} />
              Gửi lần lượt cả {expectedSheets} bảng
            </Button>
          )}
        </div>

      <div className="stepFooter">
        <Button variant="outline" onClick={() => patchDraft({ step: 3 })}>
          <Icon name="arrowLeft" size={15} />
          Quay lại Bước 3
        </Button>
      </div>
    </Card>
  );
}
