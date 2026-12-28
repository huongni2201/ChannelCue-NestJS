import { useMemo } from "react";
import { Icon } from "../components/icons";
import { Alert, Button, Card, cn, LinkButton, SectionHeader, Switch } from "../components/ui";
import { rel, type Job, type TransitionStyle } from "../api";
import { TRANSITIONS } from "../storyboard";
import { useJob } from "../use-job";
import { statusBadge } from "./status-badge";
import type { CreateController } from "./use-create-video";
import type { VariantJobState } from "./use-export";

function HookVariantJobRow({ item, onFinish, onStop }: { item: VariantJobState; onFinish: (id: string, job: Job) => void; onStop: () => void }) {
  const watched = useMemo(() => ({ id: item.id, prefixLog: [] }), [item.id]);
  const log = useJob(item.job ? null : watched, (job) => onFinish(item.id, job));
  const label = `hook-${item.index + 1}`;
  const lastLine = log.split("\n").filter(Boolean).at(-1) || "";
  return (
    <div className="sourceBanner" style={{ padding: "10px 12px" }}>
      <div>
        <span className="sourceBannerTitle">{label} · {item.title}</span>
        <p className="ccMuted">
          {item.job?.status === "completed"
            ? "Đã xuất xong"
            : item.job?.status === "error"
              ? `Lỗi: ${item.job.error || "xuất thất bại"}`
              : item.job?.status === "stopped"
                ? "Đã dừng"
                : lastLine || "Đang chờ / dựng video…"}
        </p>
      </div>
      {!item.job && (
        <div className="ccActions">
          <Button variant="ghost" size="sm" onClick={onStop}>Dừng {label}</Button>
        </div>
      )}
      {item.job?.file && (
        <div className="ccActions">
          <LinkButton variant="outline" size="sm" href={rel(item.job.file)} download={`${label}.mp4`}>
            <Icon name="download" size={14} />
            Tải {label}.mp4
          </LinkButton>
        </div>
      )}
    </div>
  );
}

export function StepExport({ c }: { c: CreateController }) {
  const {
    busyAction, cancelBatchRef, canAiScript, canAiVideo, isExporting, isProduct, isLong, gridLabel, scenesPerSheet, expectedSheets,
    totalDuration, longVideosReady, allProductVideosReady, patchDraft, generateSheetVideo, runSheets, pipeBusy, startExport, stopExport, stopVariants,
    aspectClass, draft, videoBrowserAi, jobLog, jobMessage, onOpenInEdit,
    hookCount, setHookCount, hookVariants, variantJobs, variantError, generateHookVariants, updateHookVariant, startExportVariants, finishVariantJob,
    musicFileName, musicLabel, musicError, uploadMusicFile, clearMusicFile, stopEdit,
  } = c;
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

                {sheet.editStatus === "generating" && (
                  <p className="ccMuted" role="status">
                    Antigravity đang dựng lại (10–30 phút).{" "}
                    <Button variant="ghost" size="sm" onClick={() => stopEdit(sheet.editJobId!)}>Dừng dựng</Button>
                  </p>
                )}
                {sheet.editStatus === "error" && <Alert variant="error">{sheet.editError} Xuất MP4 sẽ dùng video gốc.</Alert>}
                {sheet.editStatus === "ready" && sheet.editFileName && (
                  <div className="aiJobCol">
                    <span className="aiJobLabel"><Icon name="video" size={13} /> Bản đã dựng</span>
                    <div className={`previewStage aiJobVideo ${aspectClass}`}>
                      <video src={rel(`create/assets/${draft.projectId}/${sheet.editFileName}`)} controls playsInline />
                    </div>
                  </div>
                )}

                {sheet.videoError && <Alert variant="error">Lỗi video Bảng {sheetIndex + 1}: {sheet.videoError}</Alert>}

                <div className="aiJobActions">
                  <Button
                    variant={sheet.videoUrl ? "outline" : "default"}
                    disabled={!canAiVideo || !sheet.fileName || pipeBusy || isExporting || sheet.videoStatus === "generating"}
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
            Nhạc nền (MP3 / M4A)
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <input
                type="file"
                accept=".mp3,.m4a,audio/mpeg,audio/mp4"
                disabled={busyAction === "upload-music"}
                onChange={(e) => {
                  const file = e.target.files?.[0] || null;
                  e.target.value = "";
                  void uploadMusicFile(file);
                }}
              />
              {musicFileName && (
                <>
                  <span className="ccMuted">{musicLabel || musicFileName}</span>
                  <Button variant="ghost" size="sm" onClick={clearMusicFile}>Bỏ nhạc</Button>
                </>
              )}
            </div>
            {musicError && <small style={{ color: "var(--cc-danger, #dc2626)" }}>{musicError}</small>}
          </label>
          <label className="ccField">
            Âm lượng nhạc nền ({draft.musicVolume}%)
            <input type="range" min={0} max={100} value={draft.musicVolume} onChange={(e) => patchDraft({ musicVolume: Number(e.target.value) })} />
          </label>
        </div>
      </div>

      {isProduct && draft.storyboardSheets.some((sh) => sh.editStatus) && (
        <Switch
          checked={draft.useOriginalVideo === true}
          onChange={(on) => patchDraft({ useOriginalVideo: on })}
          description="Tắt: xuất từ bản đã dựng (lời đọc và phụ đề đã nằm sẵn trong đó, ba tuỳ chọn bên dưới không áp dụng). Logo và nhạc nền được thêm ở cả hai cách."
        >
          Xuất từ video gốc
        </Switch>
      )}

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

      <Switch
        checked={draft.keepClipAudio !== false}
        onChange={(on) => patchDraft({ keepClipAudio: on })}
        description="Âm thanh của video AI hoặc video bạn tải lên. Cảnh có giọng đọc AI thì tắt tiếng clip."
      >
        Giữ tiếng gốc của clip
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

      {draft.scenes.length > 0 && (
        <div className="finishBlock">
          <strong className="ccH3">Nhân bản theo nhiều hook mở đầu (Batch Hook)</strong>
          <p className="ccMuted">Giữ nguyên thân bài và tạo nhiều biến thể khác nhau ở 3 giây đầu để thử nghiệm.</p>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <select
              aria-label="Số bản hook"
              value={hookCount}
              onChange={(e) => setHookCount(Number(e.target.value) as 3 | 5 | 10)}
            >
              <option value={3}>3 bản</option>
              <option value={5}>5 bản</option>
              <option value={10}>10 bản</option>
            </select>
            <Button
              variant="outline"
              size="sm"
              disabled={!canAiScript || busyAction === "hook-variants" || pipeBusy}
              onClick={() => void generateHookVariants(hookCount)}
            >
              <Icon name="sparkles" size={14} />
              {busyAction === "hook-variants" ? "Đang tạo hook…" : `Tạo ${hookCount} bản hook`}
            </Button>
          </div>
          {variantError && <Alert variant="error">{variantError}</Alert>}
          {hookVariants.length > 0 && (
            <div style={{ display: "grid", gap: 8, marginTop: 10 }}>
              {hookVariants.map((h, idx) => (
                <div key={idx} className="fieldGrid2" style={{ alignItems: "start" }}>
                  <label className="ccField">
                    hook-{idx + 1} · Chữ trên màn hình (≤ 40 ký tự)
                    <input
                      value={h.title}
                      aria-invalid={!h.title.trim()}
                      maxLength={40}
                      onChange={(e) => updateHookVariant(idx, { title: e.target.value })}
                    />
                  </label>
                  <label className="ccField">
                    Lời thoại 3 giây đầu
                    <input
                      value={h.text}
                      aria-invalid={!h.text.trim()}
                      onChange={(e) => updateHookVariant(idx, { text: e.target.value })}
                    />
                  </label>
                </div>
              ))}
              {hookVariants.some(h => !h.text.trim() || !h.title.trim()) && <Alert variant="error">Điền đủ chữ trên màn hình và lời thoại cho từng bản trước khi xuất.</Alert>}
              <div>
                <Button
                  variant="default"
                  size="sm"
                  disabled={hookVariants.some(h => !h.text.trim() || !h.title.trim()) || busyAction === "render-variants" || isExporting || pipeBusy || (isProduct && !allProductVideosReady)}
                  onClick={() => void startExportVariants()}
                >
                  <Icon name="play" size={14} />
                  {busyAction === "render-variants" ? "Đang xếp hàng…" : `Xuất ${hookVariants.length} video`}
                </Button>
              </div>
            </div>
          )}
          {variantJobs.length > 0 && (
            <div style={{ display: "grid", gap: 8, marginTop: 10 }}>
              {variantJobs.some((v) => !v.job) && (
                <Button variant="outline" size="sm" onClick={() => void stopVariants(variantJobs.filter((v) => !v.job).map((v) => v.id))}>Dừng tất cả</Button>
              )}
              {variantJobs.map((item) => (
                <HookVariantJobRow key={item.id} item={item} onFinish={finishVariantJob} onStop={() => void stopVariants([item.id])} />
              ))}
            </div>
          )}
        </div>
      )}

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
