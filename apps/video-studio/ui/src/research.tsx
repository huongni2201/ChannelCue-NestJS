import { useEffect, useRef, useState, type FormEvent } from "react";
import { call, formatMinutes, formatNumber, PLATFORM_NAMES, searchBody, type Schedule, type SearchForm, type SearchResult } from "./api";
import { Report } from "./report";
import type { BuildForm } from "./build";
import type { Watched } from "./use-job";

const MODES = [
  { id: "top", title: "Theo top", hint: "Video nhiều xem nhất ngành trong 90 ngày" },
  { id: "trend", title: "Theo trend", hint: "Video đăng 7 ngày qua đang lên nhanh nhất (xem/giờ)" },
  { id: "tai-lieu", title: "Từ tài liệu", hint: "AI đọc tài liệu doanh nghiệp để ra từ khoá" },
] as const;
const PLATFORMS = Object.entries(PLATFORM_NAMES);
const MATCH_NOTES = ["đúng từ khoá và hợp bộ lọc", "gần đúng từ khoá (khớp một phần), hợp bộ lọc", "gần đúng từ khoá, bỏ lọc ngày/độ dài"];
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

interface Props { direct: boolean; build: BuildForm; setBuild: (patch: Partial<BuildForm>) => void; onJob: (job: Watched) => void }

export function Research({ direct, build, setBuild, onJob }: Props) {
  const [form, setForm] = useState<SearchForm>({ tuKhoa: "", khuVuc: "", doiThu: "", thuongHieu: "", huong: "top", taiLieu: "", khung: 90, doDai: "all", nen: Object.keys(PLATFORM_NAMES) });
  const [result, setResult] = useState<(SearchResult & { topic: string }) | null>(null);
  const [message, setMessage] = useState<{ text: string; error?: boolean }>({ text: "" });
  const [busy, setBusy] = useState(false);
  const [autoLog, setAutoLog] = useState("");
  const [copied, setCopied] = useState("");
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  const set = <K extends keyof SearchForm>(key: K, value: SearchForm[K]) => setForm((f) => ({ ...f, [key]: value }));
  const fail = (e: unknown) => setMessage({ text: (e as Error).message, error: true });
  const platforms = direct ? form.nen : form.nen.filter((id) => id !== "xiaohongshu");

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!platforms.length) return setMessage({ text: "Chọn ít nhất một nền tảng", error: true });
    setBusy(true); setResult(null);
    setMessage({ text: "AI đang lập kế hoạch, tìm trên các nền tảng rồi viết báo cáo (1–2 phút)…" });
    try {
      const j = await call<SearchResult>("search", { ...searchBody({ ...form, nen: platforms }), baoCao: true });
      setResult({ ...j, topic: form.tuKhoa.trim() });
      setMessage({ text: `Đã tìm ${(j.truyVan || []).map((t) => `“${t}”`).join(", ")}: ${j.tong} video, ${j.ds.length} ${MATCH_NOTES[j.noi || 0]}.` });
    } catch (e) { fail(e); }
    setBusy(false);
  }

  // "AI tự làm": the bridge searches, reads comments and queues a build by itself (same flow as the schedule).
  async function autoMake() {
    const topic = form.tuKhoa.trim();
    if (!topic) return setMessage({ text: "Nhập bạn kinh doanh gì trước", error: true });
    if (!platforms.length) return setMessage({ text: "Chọn ít nhất một nền tảng", error: true });
    setBusy(true); setAutoLog(""); setMessage({ text: "AI đang tìm và nghiên cứu…" });
    try {
      const body: Record<string, unknown> = { ...searchBody({ ...form, nen: platforms }), cheDo: build.cheDo, nganh: build.nganh.trim() || topic, soVideo: 1 };
      if (build.giong) body.giong = build.giong;
      const previous = (await call<Schedule>("schedule")).lanChay?.[0]?.luc;
      await call("schedule/run-now", body);
      for (let attempt = 0; attempt < 300 && alive.current; attempt++) {
        await sleep(2000);
        const latest = (await call<Schedule>("schedule").catch(() => ({} as Schedule))).lanChay?.[0];
        if (!latest || latest.luc === previous) continue;
        setAutoLog(latest.nhatKy.join("\n"));
        if (latest.trangThai === "loi") { setMessage({ text: latest.nhatKy.at(-1) || "Lỗi", error: true }); break; }
        if (latest.viec?.length) { setMessage({ text: "Nghiên cứu xong, đang dựng — theo dõi ở mục 2." }); onJob({ id: latest.viec[0], prefixLog: latest.nhatKy }); break; }
      }
    } catch (e) { fail(e); }
    setBusy(false);
  }

  async function copyReport() {
    try { await navigator.clipboard.writeText(result?.baoCao?.chu || ""); setCopied("Đã chép"); } catch { setCopied("Không chép được"); }
  }

  const pick = (link: string) => {
    if (!result) return;
    const direction = result.baoCao?.chu?.split(/^##\s+Gợi ý dựng video\s*$/im)[1]?.split(/^##\s+/m)[0];
    setBuild({ url: link, nganh: result.topic, cheDo: "viet-lai", gocNoiDung: direction?.trim().slice(0, 1900) });
    document.getElementById("url")?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  const report = result?.baoCao;
  return (
    <section className="khung">
      <h2>1. Nghiên cứu thị trường</h2>
      <form onSubmit={submit}>
        <div className="hang2">
          <label>Bạn kinh doanh gì?<input value={form.tuKhoa} onChange={(e) => set("tuKhoa", e.target.value)} placeholder="VD: máy lọc nước gia đình" maxLength={200} required /></label>
          <label>Khu vực<input value={form.khuVuc} onChange={(e) => set("khuVuc", e.target.value)} placeholder="Toàn quốc" maxLength={200} /></label>
          <label>Đối thủ đã biết (không bắt buộc, cách nhau bằng dấu phẩy)<input value={form.doiThu} onChange={(e) => set("doiThu", e.target.value)} placeholder="VD: Karofi, Kangaroo" maxLength={300} /></label>
          <label>Thương hiệu của bạn<input value={form.thuongHieu} onChange={(e) => set("thuongHieu", e.target.value)} placeholder="Để AI không xếp bạn vào đối thủ" maxLength={200} /></label>
        </div>
        <span className="nhan">Tìm theo hướng</span>
        <div className="huong" role="radiogroup">
          {MODES.map((m) => (
            <button key={m.id} type="button" role="radio" aria-checked={form.huong === m.id} onClick={() => set("huong", m.id)}><b>{m.title}</b><span>{m.hint}</span></button>
          ))}
        </div>
        {form.huong === "tai-lieu" && <label>Dán tài liệu doanh nghiệp (giới thiệu, sản phẩm, bảng giá…)<textarea rows={4} maxLength={6000} value={form.taiLieu} onChange={(e) => set("taiLieu", e.target.value)} /></label>}
        <details className="nangCao"><summary>Nâng cao</summary>
          <div className="hang">
            <label>Khung ngày <select value={form.khung} onChange={(e) => set("khung", Number(e.target.value))}><option value={7}>7 ngày</option><option value={30}>30 ngày</option><option value={90}>90 ngày</option><option value={365}>1 năm</option></select></label>
            <label>Độ dài <select value={form.doDai} onChange={(e) => set("doDai", e.target.value)}><option value="all">Mọi độ dài</option><option value="ngan">Dưới 1 phút</option><option value="vua">1–3 phút</option><option value="dai">Trên 3 phút</option></select></label>
          </div>
        </details>
        <span className="nhan">Nền tảng được tìm</span>
        <div className="nen">
          {PLATFORMS.map(([id, name]) => (
            <label key={id}><input type="checkbox" disabled={id === "xiaohongshu" && !direct} checked={platforms.includes(id)} onChange={(e) => set("nen", e.target.checked ? [...form.nen, id] : form.nen.filter((x) => x !== id))} />{name}</label>
          ))}
        </div>
        {!direct && <p className="phu">Xiaohongshu cần cấu hình TikHub và Gemini.</p>}
        <div className="nut">
          <button type="submit" disabled={busy}>Lập báo cáo</button>
          <button type="button" disabled={busy} onClick={autoMake}>AI tự làm: nghiên cứu bình luận, dựng luôn</button>
        </div>
      </form>
      <p className={message.error ? "phu loi" : "phu"}>{message.text}</p>
      {!!result?.loiNen?.length && <details className="nangCao">
        <summary>{result.loiNen.length} lượt tìm gặp lỗi</summary>
        <ul>{result.loiNen.map((error, index) => <li key={index}>{error}</li>)}</ul>
      </details>}
      {autoLog && <pre>{autoLog}</pre>}
      {report && (
        <article className="baoCao">
          <div className="dauBc"><h3>Báo cáo thị trường</h3>{report.chu && <button type="button" className="phu2" onClick={copyReport}>{copied || "Chép báo cáo"}</button>}</div>
          <div>{report.chu ? <Report markdown={report.chu} videos={result!.ds} /> : `Không viết được báo cáo${report.loi ? `: ${report.loi}` : ""}. Danh sách video vẫn dùng được.`}</div>
        </article>
      )}
      <ol>
        {result?.ds.map((video, index) => (
          <li key={video.link}>
            <img alt="" loading="lazy" referrerPolicy="no-referrer" src={video.anh && /^https:\/\//.test(video.anh) ? video.anh : undefined} />
            <div>
              <b>{video.tieuDe || "(không tiêu đề)"}</b>
              <span>{[`[${index + 1}] ${PLATFORM_NAMES[video.nen || ""] || ""}`, video.kenh, video.xem == null ? "Chưa có lượt xem" : `${formatNumber(video.xem)} xem`, video.xemGio == null ? "" : `${formatNumber(video.xemGio)} xem/giờ`, video.nen === "xiaohongshu" && video.thich != null ? `${formatNumber(video.thich)} thích` : "", video.ngay ? new Date(video.ngay).toLocaleDateString("vi-VN") : "", formatMinutes(video.giay)].filter(Boolean).join(" · ")}</span>
            </div>
            <button type="button" className="phu2" onClick={() => pick(video.link)}>Dùng video này để dựng</button>
          </li>
        ))}
      </ol>
    </section>
  );
}
