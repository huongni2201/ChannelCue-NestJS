import { Icon } from "../components/icons";
import { Alert, Button, Card, cn, LinkButton, SectionHeader, Switch } from "../components/ui";
import { rel, type TransitionStyle } from "../api";
import { TRANSITIONS } from "../storyboard";
import { statusBadge } from "./status-badge";
import type { CreateController } from "./use-create-video";

export function StepExport({ c }: { c: CreateController }) {
  const { busyAction, cancelBatchRef, canAiVideo, isExporting, isProduct, isLong, gridLabel, scenesPerSheet, expectedSheets, totalDuration, longVideosReady, allProductVideosReady, patchDraft, generateSheetVideo, runSheets, pipeBusy, startExport, stopExport, aspectClass, draft, videoBrowserAi, jobLog, jobMessage, onOpenInEdit } = c;
  return (
    <Card>
      <SectionHeader
        title={isLong ? "Bước 4 · Ghép & edit thành video dài MP4" : "Bước 4 · Video AI & xuất MP4"}
        description={
          isLong
            ? `Ghép ${draft.scenes.length} clip ngắn 5–10s (${longVideosReady}/${draft.scenes.length} đã có video, tổng ~${totalDuration}s) kèm chuyển cảnh, giọng đọc, phụ đề và logo.`
            : `Gửi prompt video của ${draft.scenes.length} cảnh kèm ảnh storyboard ${gridLabel} cho AI video${videoBrowserAi?.providerLabel ? ` (${videoBrowserAi.providerLabel})` : ""} (mục tiêu ${draft.productDuration}s), sau đó thêm phụ đề, logo và xuất MP4.`
        }
      />

      {isProduct && (
        <div className="aiJobList">
          {Array.from({ length: expectedSheets }, (_, idx) => {
            const sheetIndex = idx as 0 | 1;
            const sheet = draft.storyboardSheets[sheetIndex] || { sheetIndex, status: "idle" as const };
            const part = draft.scenes.slice(sheetIndex * scenesPerSheet, (sheetIndex + 1) * scenesPerSheet);
            const partSec = Number(part.reduce((sum, sc) => sum + (Number(sc.duration) || 0), 0).toFixed(1));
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
                  <summary>Prompt gửi đi ({part.length} cảnh)</summary>
                  <ol>
                    {part.map((sc, i) => (
                      <li key={sc.id}><b>C{sheetIndex * scenesPerSheet + i + 1} · {sc.duration}s</b> {sc.motionPrompt || sc.visualPrompt}</li>
                    ))}
                  </ol>
                </details>

                {sheet.videoError && <Alert variant="error">Lỗi video Bảng {sheetIndex + 1}: {sheet.videoError}</Alert>}

                <div className="aiJobActions">
                  <Button
                    variant={sheet.videoUrl ? "outline" : "default"}
                    disabled={!canAiVideo || !sheet.fileName || pipeBusy || isExporting}
                    onClick={() => void generateSheetVideo(sheetIndex)}
                  >
                    <Icon name={sheet.videoUrl ? "play" : "sparkles"} size={14} />
                    {generating ? "AI đang tạo video…" : sheet.videoUrl ? "Tạo lại video AI" : "Gửi prompt + ảnh cho AI video"}
                  </Button>
                  {!canAiVideo && <small className="ccMuted">Chưa cấu hình Browser AI video ở Cài đặt.</small>}
                </div>
              </section>
            );
          })}
          {expectedSheets === 2 && (
            <Button variant="outline" disabled={!canAiVideo || pipeBusy || isExporting || !draft.storyboardSheets.slice(0, 2).every((sh) => sh.fileName)} onClick={() => { cancelBatchRef.current = false; void runSheets("video", false); }}>
              <Icon name="sparkles" size={14} />
              Gửi lần lượt cả 2 bảng
            </Button>
          )}
        </div>
      )}

      <div className="finishBlock">
        <strong className="ccH3">Hoàn thiện & xuất MP4</strong>
        <p className="ccMuted">
          {isProduct ? "Video AI được giữ nguyên, chỉ thêm phụ đề, logo và nhạc nền lên trên." : "Ghép các clip kèm chuyển cảnh, giọng đọc, phụ đề và logo."}
        </p>
        <div className="fieldGrid">
          {(isLong || expectedSheets === 2) && (
            <label className="ccField">
              {isLong ? "Kiểu chuyển cảnh" : "Chuyển cảnh giữa 2 clip"}
              <select value={draft.transitionStyle} onChange={(e) => patchDraft({ transitionStyle: e.target.value as TransitionStyle })}>
                {TRANSITIONS.map((tr) => <option key={tr.id} value={tr.id}>{tr.label}</option>)}
              </select>
            </label>
          )}
          <label className="ccField">
            Nhạc nền (%)
            <input type="number" min={0} max={100} value={draft.musicVolume} onChange={(e) => patchDraft({ musicVolume: Number(e.target.value) })} />
          </label>
        </div>
      </div>

      <Switch
        checked={draft.includeSubtitles}
        onChange={(on) => patchDraft({ includeSubtitles: on })}
        description="Tự động đồng bộ phụ đề theo lời thoại của từng cảnh"
      >
        Hiển thị phụ đề từ lời thoại từng cảnh
      </Switch>

      <Switch
        checked={draft.voiceover === true}
        onChange={(on) => patchDraft({ voiceover: on })}
        description="Cảnh dài đúng bằng giọng đọc. Cần mạng: lời thoại được gửi tới dịch vụ giọng đọc Edge của Microsoft."
      >
        Đọc lời thoại bằng giọng AI
      </Switch>

      <div className="stepFooter">
        <Button variant="outline" onClick={() => patchDraft({ step: 3 })}>
          <Icon name="arrowLeft" size={15} />
          Quay lại Bước 3
        </Button>
        <div className="ccActions">
          {isExporting && (
            <Button variant="destructive" onClick={stopExport}>
              <Icon name="square" size={14} />
              Dừng xuất
            </Button>
          )}
          <Button variant="default" disabled={busyAction === "export" || isExporting || pipeBusy || (isProduct && !allProductVideosReady)} title={isProduct && !allProductVideosReady ? "Cần có video AI cho mọi bảng trước" : undefined} onClick={() => void startExport()}>
            <Icon name="play" size={15} />
            {isExporting ? "Đang xuất MP4…" : isLong ? "Ghép & xuất video dài MP4" : "Thêm phụ đề & xuất MP4"}
          </Button>
        </div>
      </div>

      {jobMessage.text && (
        <Alert variant={jobMessage.error ? "error" : draft.exportedFile ? "success" : "info"}>
          {jobMessage.text}
        </Alert>
      )}
      {jobLog && <pre className="logBox" ref={(el) => { if (el) el.scrollTop = el.scrollHeight; }}>{jobLog}</pre>}

      {draft.exportedFile && (
        <div className="sourceBanner">
          <div>
            <span className="sourceBannerTitle">Video đã xuất sẵn sàng</span>
            <p className="ccMuted">Tải tệp MP4 về máy hoặc chuyển sang Chỉnh sửa video để edit sâu thêm (lồng tiếng, che chữ, phụ đề).</p>
          </div>
          <div className="ccActions">
            <LinkButton variant="default" size="sm" href={rel(draft.exportedFile)} download={`channelcue-${draft.createType}-${draft.projectId.slice(0, 8)}.mp4`}>
              <Icon name="download" size={14} />
              Tải MP4
            </LinkButton>
            <Button variant="outline" size="sm" onClick={() => onOpenInEdit(draft.exportedFile, draft.topic)}>
              <Icon name="scissors" size={14} />
              Mở trong Chỉnh sửa video
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}
