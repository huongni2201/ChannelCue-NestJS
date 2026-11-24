import { useEffect, useState } from "react";
import { call, type Frame, type Job, type Voice } from "./api";
import { FrameDrawer } from "./frame-drawer";
import { useJob, type Watched } from "./use-job";

export interface BuildForm { url: string; nganh: string; cheDo: string; giong: string; gocNoiDung?: string }

const MODES = [
  ["tu-dong", "Tự chọn: nước ngoài thì dịch, tiếng Việt thì làm lại"],
  ["dich", "Dịch & lồng tiếng Việt"],
  ["viet-lai", "Làm mới: viết lời Việt mới (video Việt hoặc nước ngoài)"],
  ["tao-moi", "Tạo mới cho sản phẩm"],
];
const SUBTITLE_STYLES: [string, string][] = [["mac_dinh", "Mặc định"], ["karaoke_vang", "Karaoke vàng"], ["highlight_xanh", "Highlight xanh"], ["toi_gian", "Tối giản"], ["sach_dep", "Sạch đẹp"], ["de_doc", "Dễ đọc"], ["rap_phim", "Rạp phim"], ["tiktok", "TikTok"], ["tiktok_trang", "TikTok trắng"], ["reels_vang", "Reels vàng"], ["dam_hien_dai", "Đậm hiện đại"], ["vang_noi_bat", "Vàng nổi bật"], ["trending_trang", "Trending trắng"]];
const LANGUAGES: [string, string][] = [["", "Tự nhận"], ["zh", "Trung"], ["en", "Anh"], ["ko", "Hàn"], ["ja", "Nhật"], ["th", "Thái"]];

/** Dubbing options; the bridge range-checks every value, the inputs mirror those ranges. */
const DEFAULT_DUB = { ngonNgu: "", tocDo: 1, giongGoc: 0, nhac: 35, kieuPhuDe: "mac_dinh", viTri: 75, coChu: 18, phong: 1, tocDoVideo: 1, chenPhuDe: true, latNgang: false, xoaMetadata: true };

interface Props { form: BuildForm; setForm: (patch: Partial<BuildForm>) => void; watched: Watched | null; onWatch: (job: Watched) => void; onDone: () => void }

export function Build({ form, setForm, watched, onWatch, onDone }: Props) {
  const [voices, setVoices] = useState<Voice[]>([]);
  const [dub, setDub] = useState(DEFAULT_DUB);
  const [frames, setFrames] = useState<Frame[]>([]);
  const [preview, setPreview] = useState<{ file: string; url: string } | null>(null);
  const [second, setSecond] = useState("");
  const [autoBlur, setAutoBlur] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean }>({ text: "" });
  const [frameMessage, setFrameMessage] = useState<{ text: string; error?: boolean }>({ text: "" });
  const [finished, setFinished] = useState<Job | null>(null);

  useEffect(() => { call<Voice[]>("voices").then((v) => setVoices(Array.isArray(v) ? v : [])).catch(() => {}); }, []);

  const log = useJob(watched, (job) => {
    setFinished(job);
    if (job.trangThai === "xong") { setMessage({ text: "Xong. Video ở mục 3." }); onDone(); }
    else setMessage({ text: job.loi || "Đã dừng", error: true });
  });

  const setDubField = <K extends keyof typeof DEFAULT_DUB>(key: K, value: (typeof DEFAULT_DUB)[K]) => setDub((d) => ({ ...d, [key]: value }));
  const num = (key: "tocDo" | "giongGoc" | "nhac" | "viTri" | "coChu" | "phong" | "tocDoVideo", min: number, max: number, step = 1) => (
    <input type="number" min={min} max={max} step={step} value={dub[key]} onChange={(e) => setDubField(key, Number(e.target.value))} />
  );

  // Changing the link invalidates the downloaded preview and its frames.
  const changeUrl = (url: string) => {
    setForm({ url, gocNoiDung: undefined });
    if (preview && url.trim() !== preview.url) { setPreview(null); setFrames([]); setFrameMessage({ text: "" }); }
  };

  async function openPreview() {
    const url = form.url.trim();
    if (!/^https?:\/\//.test(url)) return setFrameMessage({ text: "Dán link video gốc trước", error: true });
    setBusy(true); setFrameMessage({ text: "Đang tải video về máy…" });
    try {
      const { ten } = await call<{ ten: string }>("preview", { url });
      setPreview({ file: ten, url }); setFrames([]);
      setFrameMessage({ text: "Tua tới chỗ có phụ đề cũ rồi kéo chuột vẽ khung lên chữ." });
    } catch (e) { setFrameMessage({ text: (e as Error).message, error: true }); }
    setBusy(false);
  }

  async function start() {
    const url = form.url.trim();
    if (!/^https?:\/\//.test(url)) return setMessage({ text: "Dán link video gốc trước", error: true });
    setBusy(true); setFinished(null);
    try {
      const body: Record<string, unknown> = { url, cheDo: form.cheDo, nen: /tiktok|douyin/.test(url) ? "tiktok" : "khac" };
      if (form.nganh.trim()) body.nganh = form.nganh.trim();
      if (form.cheDo !== "dich" && form.gocNoiDung?.trim()) body.gocNoiDung = `Định hướng dựng video:\n${form.gocNoiDung.trim()}`;
      if (form.giong) body.giong = form.giong;
      if (second) body.giong2 = second;
      body.cheSub = (frames.length && preview?.url === url) || autoBlur ? "1" : "0";
      if (frames.length && preview?.url === url) { body.vungMo = JSON.stringify(frames); body.tepGoc = preview.file; }
      if (form.cheDo === "dich" || form.cheDo === "tu-dong") {
        body.lt = JSON.stringify({ ngonNgu: dub.ngonNgu, tocDo: dub.tocDo, amLuongGiongGoc: dub.giongGoc / 100, amLuongNhac: dub.nhac / 100, kieuPhuDe: dub.kieuPhuDe, viTriPhuDe: dub.viTri, coChu: dub.coChu, phong: dub.phong, tocDoVideo: dub.tocDoVideo, chenPhuDe: dub.chenPhuDe, latNgang: dub.latNgang, xoaMetadata: dub.xoaMetadata });
      }
      const { id, truoc } = await call<{ id: string; truoc: number }>("build", body);
      setMessage({ text: truoc ? `Đã xếp hàng, còn ${truoc} video trước` : "Đang dựng…" });
      onWatch({ id, prefixLog: [] });
    } catch (e) { setMessage({ text: (e as Error).message, error: true }); }
    setBusy(false);
  }

  const stop = async () => { if (watched) await call(`jobs/${watched.id}/stop`, {}).catch(() => {}); };
  const running = !!watched && !finished;
  const voiceOption = (v: Voice) => <option key={v.id} value={String(v.id)}>{`${v.ten} · ${v.gioi === "female" ? "nữ" : v.gioi === "male" ? "nam" : ""} ${v.vung || ""}`.trim()}</option>;

  return (
    <section className="khung">
      <h2>2. Dựng</h2>
      <label htmlFor="url">Link video gốc (chọn ở trên hoặc dán TikTok, Douyin, Reels, Shorts)</label>
      <input id="url" value={form.url} onChange={(e) => changeUrl(e.target.value)} placeholder="https://www.tiktok.com/@…/video/…" />
      <div className="hang">
        <label>Cách làm <select value={form.cheDo} onChange={(e) => setForm({ cheDo: e.target.value })}>{MODES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>
        <label>Giọng 1 <select value={form.giong} onChange={(e) => setForm({ giong: e.target.value })}><option value="">Mặc định (9019)</option>{voices.map(voiceOption)}</select></label>
        <label>Giọng 2 (video 2 người) <select value={second} onChange={(e) => setSecond(e.target.value)}><option value="">Không — một giọng</option>{voices.map(voiceOption)}</select></label>
        <label>Ngành / sản phẩm <input value={form.nganh} onChange={(e) => setForm({ nganh: e.target.value })} maxLength={200} placeholder="vd. tiệm bánh kem" /></label>
      </div>
      {form.cheDo !== "dich" && <label>Định hướng dựng video
        <textarea rows={4} maxLength={1900} value={form.gocNoiDung ?? ""} onChange={(e) => setForm({ gocNoiDung: e.target.value })} placeholder="Câu mở, cảnh cần có, lời kêu gọi hành động" />
      </label>}
      {(form.cheDo === "dich" || form.cheDo === "tu-dong") && (
        <details className="nangCao" open>
          <summary>Tuỳ chỉnh lồng tiếng (giống trang Lồng tiếng)</summary>
          <div className="hang">
            <label>Ngôn ngữ gốc <select value={dub.ngonNgu} onChange={(e) => setDubField("ngonNgu", e.target.value)}>{LANGUAGES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>
            <label>Tốc độ giọng {num("tocDo", 0.7, 1.5, 0.05)}</label>
            <label>Giọng gốc (%) {num("giongGoc", 0, 100)}</label>
            <label>Nhạc nền (%) {num("nhac", 0, 100)}</label>
            <label>Kiểu phụ đề <select value={dub.kieuPhuDe} onChange={(e) => setDubField("kieuPhuDe", e.target.value)}>{SUBTITLE_STYLES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>
            <label>Vị trí phụ đề (%) {num("viTri", 5, 95)}</label>
            <label>Cỡ chữ {num("coChu", 10, 60)}</label>
            <label>Phóng to (chống trùng) {num("phong", 1, 2, 0.05)}</label>
            <label>Tốc độ video {num("tocDoVideo", 0.8, 1.3, 0.05)}</label>
          </div>
          <label className="o"><input type="checkbox" checked={dub.chenPhuDe} onChange={(e) => setDubField("chenPhuDe", e.target.checked)} /> Chèn phụ đề tiếng Việt</label>
          <label className="o"><input type="checkbox" checked={dub.latNgang} onChange={(e) => setDubField("latNgang", e.target.checked)} /> Lật ngang</label>
          <label className="o"><input type="checkbox" checked={dub.xoaMetadata} onChange={(e) => setDubField("xoaMetadata", e.target.checked)} /> Xoá metadata</label>
        </details>
      )}
      <div className="veKhung">
        <p className="phu">Che phụ đề cũ: bấm "Mở video", tua tới chỗ có chữ rồi kéo chuột vẽ khung lên chữ. Vẽ được nhiều khung. Không vẽ thì AI tự tìm chữ để che.</p>
        <button type="button" disabled={busy} onClick={openPreview}>Mở video để vẽ khung</button>
        {frames.length > 0 && preview?.url === form.url.trim() && <button type="button" onClick={() => setFrames([])}>Xoá hết khung</button>}
        <label className="o"><input type="checkbox" checked={autoBlur} onChange={(e) => setAutoBlur(e.target.checked)} /> Không vẽ thì để AI tự che</label>
        {preview?.url === form.url.trim() && <FrameDrawer file={preview.file} frames={frames} onChange={setFrames} />}
        <p className={frameMessage.error ? "phu loi" : "phu"}>{frames.length ? `${frames.length} khung sẽ được làm mờ` : frameMessage.text}</p>
      </div>
      <div className="nut">
        <button type="button" disabled={busy || running} onClick={start}>Dựng video</button>
        {running && <button type="button" className="phu2" onClick={stop}>Dừng</button>}
      </div>
      <p className={message.error ? "phu loi" : "phu"}>{message.text}</p>
      {log && <pre ref={(el) => { if (el) el.scrollTop = el.scrollHeight; }}>{log}</pre>}
    </section>
  );
}
