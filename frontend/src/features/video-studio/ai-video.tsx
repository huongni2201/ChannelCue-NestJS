import { useCallback, useRef, useState } from "react";
import { PROMPT_TARGETS, videoRequestText, type PromptTarget, type VideoAspect, type VideoAudio, type VideoCapability, type VideoJob, type VideoJobStatus } from "@shared/video-jobs";
import { useRemote } from "@/shared/lib/use-remote";
import { Dialog } from "@/shared/ui/dialog";
import { call, randomHex, read, rel, uploadCreateAsset } from "./api";
import { Alert, Badge, Button, Card, LinkButton, SectionHeader } from "./components/ui";
import { dateTime } from "@/shared/lib/time";

const STATUS: Record<VideoJobStatus, string> = {
  queued: "Đang chờ lượt", preparing: "Đang chuẩn bị", submitting: "Đang gửi", waiting: "Đang chờ AI",
  checking: "Đang kiểm tra tệp", review: "Chờ bạn duyệt", approved: "Đã chọn", blocked: "Cần xử lý tài khoản",
  needs_check: "Cần đối chiếu", failed: "Lỗi", cancelled: "Đã dừng",
};
const RUNNING: VideoJobStatus[] = ["queued", "preparing", "submitting", "waiting", "checking"];
const errorText = (e: unknown) => (e instanceof Error ? e.message : "Có lỗi xảy ra");

interface Picked { assetId: string; name: string; fileName: string; url: string }

/** Gửi ảnh và yêu cầu thẳng tới AI, hoặc nhờ AI chữ viết prompt để tự dán sang nơi khác. Không đi qua storyboard hay trình dựng trên máy. */
export function AiVideo({ providers }: { providers: VideoCapability[] }) {
  const [projectId, setProjectId] = useState(() => randomHex(16));
  const [images, setImages] = useState<Picked[]>([]);
  const [prompt, setPrompt] = useState("");
  const [aspectRatio, setAspect] = useState<VideoAspect>("9:16");
  const [durationSec, setDuration] = useState(6);
  const [audio, setAudio] = useState<VideoAudio>("with");
  const [account, setAccount] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean }>({ text: "" });
  const [promptFor, setPromptFor] = useState<PromptTarget>("veo");
  const [written, setWritten] = useState("");
  const [writing, setWriting] = useState(false);
  // Giữ khoá khi lời gọi lỗi, nên bấm lại sau khi mất mạng không tạo việc thứ hai.
  const sent = useRef({ payload: "", key: "" });

  const target = providers.find((p) => `${p.provider}:${p.accountId}` === account) ?? providers[0];

  const loadJobs = useCallback((signal: AbortSignal) => read<{ jobs: VideoJob[] }>("requests", signal), []);
  const jobs = useRemote(loadJobs, (data) => (data?.jobs.some((j) => RUNNING.includes(j.status)) ? 3000 : undefined));

  const run = async (action: () => Promise<unknown>, done = "") => {
    setBusy(true);
    setMessage({ text: "" });
    try {
      await action();
      setMessage({ text: done });
      await jobs.reload();
    } catch (e) {
      setMessage({ text: errorText(e), error: true });
    } finally {
      setBusy(false);
    }
  };

  const addImages = (files: FileList | null) => run(async () => {
    for (const file of Array.from(files ?? [])) {
      const up = await uploadCreateAsset(projectId, file);
      if (!up.assetId) throw new Error("Máy chủ chưa bật điều phối video AI");
      setImages((list) => [...list, { assetId: up.assetId!, name: up.name, fileName: up.fileName, url: up.url }]);
    }
  });

  const send = () => run(async () => {
    const body = {
      operation: "generate", provider: target.provider, accountId: target.accountId,
      referenceAssetIds: images.map((i) => i.assetId), prompt, output: { aspectRatio, durationSec, audio },
    };
    const payload = JSON.stringify([projectId, body]);
    if (sent.current.payload !== payload) sent.current = { payload, key: randomHex(12) };
    await call(`projects/${projectId}/requests`, { ...body, requestKey: sent.current.key });
    // Đã nhận: bấm gửi lần nữa là muốn thêm một video, không phải thử lại lời gọi cũ.
    sent.current = { payload: "", key: "" };
  },"Đã xếp hàng. Tiến trình hiện bên dưới, đóng tab vẫn xem lại được.");

  const writePrompt = () => run(async () => {
    setWriting(true);
    try {
      const { text } = await call<{ text: string }>("create/video-prompt", {
        projectId, referenceFileNames: images.map((i) => i.fileName), idea: prompt, target: promptFor, aspectRatio, durationSec, audio,
      });
      setWritten(text);
    } finally {
      setWriting(false);
    }
  });

  const copyWritten = () => run(async () => {
    try {
      await navigator.clipboard.writeText(written);
    } catch {
      throw new Error("Không sao chép được. Bôi đen chữ trong ô rồi bấm Ctrl+C.");
    }
  }, "Đã sao chép tất cả prompt.");

  const startOver = () => {
    setWritten("");
    setProjectId(randomHex(16));
    setImages([]);
    setPrompt("");
    setMessage({ text: "" });
  };

  const choose = (job: VideoJob, reason: string) => run(async () => {
    const { project } = await read<{ project: { draftVersion: number } }>(`projects/${job.projectId}`);
    await call(`projects/${job.projectId}/versions/${job.resultAssetId}/select`, { draftVersion: project.draftVersion, reason });
  });

  // Electron không có window.prompt: hỏi lý do bằng hộp thoại của app.
  const [accepting, setAccepting] = useState<VideoJob | null>(null);
  const [reason, setReason] = useState("");
  const askThenChoose = (job: VideoJob) => {
    if (!job.result!.warnings.length) return void choose(job, "");
    setReason("");
    setAccepting(job);
  };

  const retry = (job: VideoJob) => {
    const risky = job.status === "needs_check" || job.status === "cancelled" || job.errorCode === "abandoned";
    if (risky && !window.confirm("Lượt trước có thể đã gửi. Gửi lại có thể bị tính lượt hai lần. Gửi lại?")) return;
    void run(() => call(`requests/${job.id}/retry`, { confirmResend: risky }));
  };

  const attach = (job: VideoJob, file?: File) => file && run(async () => {
    const up = await uploadCreateAsset(job.projectId, file);
    await call(`requests/${job.id}/reconcile`, { assetId: up.assetId });
  }, "Đã nhận tệp, ghi nguồn nhập thủ công.");

  const tooMany = !!target && images.length > target.maxFiles;

  return (
    <div className="pageStack">
      <Card>
        <SectionHeader
          title="Ảnh thành video"
          description="AI làm toàn bộ hình và tiếng. ChannelCue chỉ gửi yêu cầu, nhận và giữ nguyên tệp trả về."
          actions={<Button variant="ghost" size="sm" onClick={startOver} disabled={busy}>Làm mới</Button>}
        />
        {!target && <Alert variant="warning">Chưa gửi tạo video được: chọn nhà cung cấp Tạo video trong Thiết lập › Cài đặt, rồi đăng nhập ở Thêm kênh. Vẫn dùng được AI viết prompt.</Alert>}
          <div className="formStack">
            {target?.state === "unverified" && <Alert variant="warning">Luồng {target.provider} chưa được kiểm chứng trên tài khoản thật. Kết quả có thể lỗi.</Alert>}
            <label className="ccField">Ảnh gốc (theo thứ tự chọn)
              <input type="file" accept="image/png,image/jpeg,image/webp" multiple disabled={busy} onChange={(e) => { void addImages(e.target.files); e.target.value = ""; }} />
            </label>
            {images.length > 0 && (
              <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
                {images.map((img, i) => (
                  <li key={img.assetId} className="grid justify-items-center gap-1">
                    <img src={rel(img.url)} alt={`Ảnh ${i + 1}: ${img.name}`} className="h-24 w-24 rounded-md border object-cover" />
                    <Button variant="ghost" size="sm" onClick={() => setImages((list) => list.filter((x) => x !== img))}>Bỏ ảnh {i + 1}</Button>
                  </li>
                ))}
              </ul>
            )}
            <label className="ccField">Mô tả video
              <textarea rows={4} maxLength={8000} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Giữ nguyên màu và nhãn sản phẩm. Máy cố định, ngón cái ấn chốt, nắp bật lên…" />
            </label>
            <div className="fieldGrid">
              <label className="ccField">Tỉ lệ
                <select value={aspectRatio} onChange={(e) => setAspect(e.target.value as VideoAspect)}>
                  <option value="9:16">9:16</option><option value="1:1">1:1</option><option value="16:9">16:9</option><option value="4:3">4:3</option>
                </select>
              </label>
              <label className="ccField">Thời lượng (giây)
                <input type="number" min={1} max={600} value={durationSec} onChange={(e) => setDuration(Number(e.target.value))} />
              </label>
              <label className="ccField">Âm thanh
                <select value={audio} onChange={(e) => setAudio(e.target.value as VideoAudio)}>
                  <option value="with">Có tiếng</option><option value="none">Không tiếng</option>
                </select>
              </label>
              {target && (
                <label className="ccField">Tài khoản nhận
                  <select value={`${target.provider}:${target.accountId}`} onChange={(e) => setAccount(e.target.value)}>
                    {providers.map((p) => <option key={`${p.provider}:${p.accountId}`} value={`${p.provider}:${p.accountId}`}>{p.provider} · {p.label}</option>)}
                  </select>
                </label>
              )}
            </div>
            <div className="fieldGrid">
              <label className="ccField">Viết prompt cho
                <select value={promptFor} onChange={(e) => setPromptFor(e.target.value as PromptTarget)}>
                  {Object.entries(PROMPT_TARGETS).map(([id, t]) => <option key={id} value={id}>{t.label}</option>)}
                </select>
              </label>
            </div>
            <div className="ccActions">
              <Button variant="outline" onClick={() => void writePrompt()} disabled={busy || (!images.length && !prompt.trim())}>
                {writing ? "AI đang viết prompt…" : "AI viết prompt"}
              </Button>
              {written && <Button onClick={() => void copyWritten()} disabled={busy}>Copy tất cả</Button>}
            </div>
            {written && (
              <label className="ccField">Prompt AI viết{images.length > 0 && " (nhớ đính kèm cùng ảnh tham chiếu)"}
                <textarea rows={14} value={written} onChange={(e) => setWritten(e.target.value)} />
              </label>
            )}
            {target && (
              <>
                <p className="ccMuted">Sẽ gửi {images.length} ảnh tới {target.provider} · {target.label} kèm lời dưới đây. Tỉ lệ, thời lượng và tiếng là yêu cầu, AI có thể không đáp ứng đúng.</p>
                {prompt.trim() && <p className="ccMuted m-0 whitespace-pre-wrap break-words rounded-md border p-2">{videoRequestText(prompt, { aspectRatio, durationSec, audio })}</p>}
                {tooMany && <Alert variant="error">Đích này nhận tối đa {target.maxFiles} ảnh mỗi lượt.</Alert>}
                <div className="ccActions">
                  <Button onClick={() => void send()} disabled={busy || !images.length || !prompt.trim() || tooMany}>
                    {busy ? "Đang xử lý…" : "Gửi tạo video"}
                  </Button>
                </div>
              </>
            )}
          </div>
        {message.text && <Alert variant={message.error ? "error" : "success"}>{message.text}</Alert>}
      </Card>

      <Card>
        <SectionHeader title="Đang xử lý và kết quả" description="20 việc gần nhất." />
        {jobs.error && <Alert variant="error">{jobs.error} <Button variant="ghost" size="sm" onClick={() => void jobs.reload()}>Thử lại</Button></Alert>}
        {jobs.data && !jobs.data.jobs.length && <p className="ccMuted">Chưa có việc nào.</p>}
        {jobs.data?.jobs.map((job) => (
          <article key={job.id} className="grid gap-2 rounded-lg border p-3">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={job.status === "failed" || job.status === "needs_check" || job.status === "blocked" ? "warn" : "info"}>{STATUS[job.status]}</Badge>
              <span className="ccMuted">{job.provider} · {dateTime(job.createdAt)}</span>
            </div>
            <p className="m-0 break-words">{job.prompt}</p>
            {job.error && <Alert variant="error">{job.error}</Alert>}
            {job.result && (
              <>
                <video src={rel(job.result.url)} controls playsInline className="max-h-96 max-w-full rounded-md" />
                {job.result.warnings.map((w) => <Alert key={w} variant="warning">{w}</Alert>)}
              </>
            )}
            <div className="ccActions">
              {job.result && <LinkButton variant="outline" size="sm" href={rel(job.result.url)} download={job.result.name}>Tải bản gốc</LinkButton>}
              {job.status === "review" && <Button size="sm" disabled={busy} onClick={() => askThenChoose(job)}>Chọn bản dùng</Button>}
              {(RUNNING.includes(job.status) || job.status === "blocked" || job.status === "needs_check") && (
                <Button variant="ghost" size="sm" disabled={busy} onClick={() => void run(() => call(`requests/${job.id}/cancel`, {}), "Đã ngừng theo dõi. Nếu đã gửi, nhà cung cấp vẫn có thể tạo và tính lượt.")}>Dừng</Button>
              )}
              {["failed", "blocked", "cancelled", "needs_check"].includes(job.status) && (
                <Button variant="outline" size="sm" disabled={busy} onClick={() => retry(job)}>Gửi lại</Button>
              )}
              {job.status === "needs_check" && (
                <>
                  <label className="ccField">Nhập video đã tải thủ công
                    <input type="file" accept="video/mp4,video/webm,video/quicktime" disabled={busy} onChange={(e) => { void attach(job, e.target.files?.[0]); e.target.value = ""; }} />
                  </label>
                  <Button variant="ghost" size="sm" disabled={busy} onClick={() => void run(() => call(`requests/${job.id}/reconcile`, { abandon: true }))}>Bỏ việc này</Button>
                </>
              )}
            </div>
          </article>
        ))}
      </Card>
      <Dialog open={!!accepting} onClose={() => setAccepting(null)} label="Nhận video AI">
        <h3>Bản này có cảnh báo</h3>
        <ul>{accepting?.result?.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>
        <label className="ccField">
          Vì sao vẫn chấp nhận?
          <textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
        </label>
        <div className="ccActions">
          <Button variant="ghost" size="sm" onClick={() => setAccepting(null)}>Huỷ</Button>
          <Button size="sm" disabled={!reason.trim()} onClick={() => { const job = accepting!; setAccepting(null); void choose(job, reason.trim()); }}>Chấp nhận</Button>
        </div>
      </Dialog>
    </div>
  );
}
