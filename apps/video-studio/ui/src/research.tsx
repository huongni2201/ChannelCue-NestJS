import { useState, type Dispatch, type FormEvent, type SetStateAction } from "react";
import {
  call, extractReportBrief, formatMinutes, formatNumber, PLATFORM_NAMES, searchBody,
  type BrowserAiStatus, type ReportBrief, type ResearchState, type SearchForm, type SearchResult,
} from "./api";
import { Icon } from "./components/icons";
import { Alert, Badge, Button, Card, cn, SectionHeader } from "./components/ui";
import { Report } from "./report";

const MODES = [
  { id: "top", title: "Theo top", hint: "Video nhiều xem nhất ngành trong khung ngày" },
  { id: "trend", title: "Theo trend", hint: "Video đăng 7 ngày qua đang lên nhanh nhất (xem/giờ)" },
  { id: "tai-lieu", title: "Từ tài liệu", hint: "AI đọc tài liệu doanh nghiệp để phân tích thị trường" },
] as const;

const PLATFORMS = Object.entries(PLATFORM_NAMES);

interface Props {
  state: ResearchState;
  setState: Dispatch<SetStateAction<ResearchState>>;
  browserAi?: BrowserAiStatus;
  onCreateFromReport: (brief: ReportBrief) => void;
}

export function Research({ state, setState, browserAi, onCreateFromReport }: Props) {
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const { form, result, message } = state;
  const setForm = <K extends keyof SearchForm>(key: K, value: SearchForm[K]) =>
    setState((s) => ({ ...s, form: { ...s.form, [key]: value } }));
  const setMessage = (next: { text: string; error?: boolean }) => setState((s) => ({ ...s, message: next }));
  const fail = (e: unknown) => setMessage({ text: (e as Error).message, error: true });
  const platforms = form.nen;
  const aiReady = !!browserAi?.ready;
  const providerLabel = browserAi?.providerLabel || browserAi?.provider || "AI trình duyệt";

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!platforms.length) return setMessage({ text: "Chọn ít nhất một nền tảng", error: true });
    if (!aiReady) return setMessage({ text: browserAi?.problem || "Chưa cấu hình AI trình duyệt ở Cài đặt", error: true });
    setBusy(true);
    setState((s) => ({ ...s, result: null, message: { text: `Đang mở trình duyệt ${providerLabel} để nghiên cứu và lập báo cáo (1–3 phút)…` } }));
    try {
      const j = await call<SearchResult>("search", { ...searchBody({ ...form, nen: platforms }), baoCao: true });
      const usedLabel = browserAi?.providers?.find((p) => p.id === j.nhaCungCap)?.label || (j.nhaCungCap === browserAi?.provider ? providerLabel : j.nhaCungCap) || providerLabel;
      setState((s) => ({
        ...s,
        result: { ...j, topic: form.tuKhoa.trim() },
        message: {
          text: `Đã lập báo cáo qua ${usedLabel}${j.ds.length ? ` kèm ${j.ds.length} video tham khảo` : ""}.`,
        },
      }));
    } catch (e) { fail(e); }
    setBusy(false);
  }

  async function copyReport() {
    try {
      await navigator.clipboard.writeText(result?.baoCao?.chu || "");
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setMessage({ text: "Không chép được báo cáo vào khay nhớ tạm.", error: true });
    }
  }

  const handleCreateFromReport = () => {
    if (!result) return;
    const brief = extractReportBrief(result.baoCao?.chu || "", result.topic);
    onCreateFromReport(brief);
  };

  const report = result?.baoCao;
  return (
    <div className="pageStack">
      <Card>
        <SectionHeader
          title="Nghiên cứu thị trường"
          description="Dùng trình duyệt web AI (ChatGPT, Gemini, Muse…) cấu hình trong Cài đặt để nghiên cứu & lập báo cáo — không dùng khoá API."
        />

        <form onSubmit={submit} className="formStack">
          <div className="fieldGrid2">
            <label className="ccField">
              Ngành hoặc sản phẩm
              <input value={form.tuKhoa} onChange={(e) => setForm("tuKhoa", e.target.value)} placeholder="VD: máy lọc nước gia đình" maxLength={200} required />
            </label>
            <label className="ccField">
              Khu vực
              <input value={form.khuVuc} onChange={(e) => setForm("khuVuc", e.target.value)} placeholder="Toàn quốc" maxLength={200} />
            </label>
            <label className="ccField">
              Đối thủ đã biết (không bắt buộc)
              <input value={form.doiThu} onChange={(e) => setForm("doiThu", e.target.value)} placeholder="VD: Karofi, Kangaroo" maxLength={300} />
            </label>
            <label className="ccField">
              Thương hiệu của bạn
              <input value={form.thuongHieu} onChange={(e) => setForm("thuongHieu", e.target.value)} placeholder="Để AI không xếp bạn vào đối thủ" maxLength={200} />
            </label>
          </div>

          <div className="fieldGroup">
            <span className="fieldLabel">Chế độ nghiên cứu</span>
            <div className="modeGrid" role="radiogroup" aria-label="Chế độ nghiên cứu">
              {MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  role="radio"
                  aria-checked={form.huong === m.id}
                  className="modeCard"
                  onClick={() => setForm("huong", m.id)}
                >
                  <span className="modeCardTitle">{m.title}</span>
                  <span className="modeCardHint">{m.hint}</span>
                </button>
              ))}
            </div>
          </div>

          {form.huong === "tai-lieu" && (
            <label className="ccField">
              Tài liệu doanh nghiệp (giới thiệu, sản phẩm, bảng giá…)
              <textarea
                rows={4}
                maxLength={6000}
                value={form.taiLieu}
                onChange={(e) => setForm("taiLieu", e.target.value)}
                placeholder="Dán mô tả sản phẩm, lợi thế, bảng giá hoặc câu hỏi thường gặp…"
              />
            </label>
          )}

          <div className="fieldGrid">
            <label className="ccField">
              Ngày đăng
              <select value={form.khung} onChange={(e) => setForm("khung", Number(e.target.value))}>
                <option value={7}>7 ngày qua</option>
                <option value={30}>30 ngày qua</option>
                <option value={90}>90 ngày qua</option>
                <option value={365}>1 năm qua</option>
              </select>
            </label>
            <label className="ccField">
              Độ dài video
              <select value={form.doDai} onChange={(e) => setForm("doDai", e.target.value)}>
                <option value="all">Mọi độ dài</option>
                <option value="ngan">Dưới 1 phút</option>
                <option value="vua">1–3 phút</option>
                <option value="dai">Trên 3 phút</option>
              </select>
            </label>
          </div>

          <div className="fieldGroup">
            <span className="fieldLabel">Nền tảng tìm kiếm</span>
            <div className="platformRow">
              {PLATFORMS.map(([id, name]) => {
                const checked = platforms.includes(id);
                return (
                  <label key={id} className={cn("platformPill", checked && "isChecked")}>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => setForm("nen", e.target.checked ? [...form.nen, id] : form.nen.filter((x) => x !== id))}
                    />
                    <span>{name}</span>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="ccActions">
            <Button type="submit" variant="default" disabled={busy || !aiReady}>
              <Icon name="search" size={15} />
              {busy ? "Đang nghiên cứu…" : "Lập báo cáo nghiên cứu"}
            </Button>
          </div>

          {aiReady ? (
            <Alert variant="info">
              Đang dùng AI trình duyệt: <b>{providerLabel}</b>{browserAi?.accountLabel ? ` (${browserAi.accountLabel})` : ""} — có thể đổi nhà cung cấp hoặc tài khoản trong <b>Cài đặt</b>.
            </Alert>
          ) : (
            <Alert variant="warning">
              Chưa cấu hình AI trình duyệt ({browserAi?.problem || "vào Cài đặt để chọn ChatGPT / Gemini / Muse và tài khoản đã đăng nhập"}).
            </Alert>
          )}
        </form>

        {message.text && <Alert variant={message.error ? "error" : "info"}>{message.text}</Alert>}

        {!!result?.loiNen?.length && (
          <details className="ccDetails">
            <summary className="ccDetailsSummary">
              <span>{result.loiNen.length} lượt tìm gặp lỗi</span>
              <Icon name="chevronDown" size={15} className="ccDetailsChevron" />
            </summary>
            <div className="ccDetailsBody">
              <ul style={{ margin: 0, paddingLeft: 18 }}>
                {result.loiNen.map((error, index) => <li key={index} className="ccMuted">{error}</li>)}
              </ul>
            </div>
          </details>
        )}
      </Card>

      {result && (
        <section className="researchResultsGrid">
          <Card>
            <SectionHeader
              as="h3"
              title={`Báo cáo thị trường · ${result.topic}`}
              description="Các số [n] liên kết trực tiếp tới video tham khảo tương ứng."
              actions={
                <>
                  <Button variant="default" size="sm" onClick={handleCreateFromReport}>
                    <Icon name="film" size={14} />
                    Tạo video từ báo cáo
                  </Button>
                  {report?.chu && (
                    <Button variant="outline" size="sm" onClick={copyReport}>
                      <Icon name={copied ? "check" : "copy"} size={14} />
                      {copied ? "Đã chép" : "Chép báo cáo"}
                    </Button>
                  )}
                </>
              }
            />
            <div className="reportBody">
              {report?.chu
                ? <Report markdown={report.chu} videos={result.ds} />
                : <Alert variant="warning">Không viết được báo cáo{report?.loi ? `: ${report.loi}` : ""}. Danh sách video bên cạnh vẫn dùng được.</Alert>}
            </div>
          </Card>

          <Card>
            <SectionHeader
              as="h3"
              title={`Video tham khảo (${result.ds.length})`}
              description="Link video thật tìm được từ báo cáo nghiên cứu."
            />
            {result.ds.length === 0 ? (
              <div className="emptyState">AI trình duyệt chưa kèm link video cụ thể trong lượt này — bạn vẫn có thể bấm “Tạo video từ báo cáo” ở bên cạnh.</div>
            ) : (
              <ol className="refVideoList">
                {result.ds.map((video, index) => {
                  const missingViews = video.xem == null;
                  const platformLabel = PLATFORM_NAMES[video.nen || ""] || video.nen || "";
                  const metaParts = [
                    video.kenh,
                    video.ngay ? new Date(video.ngay).toLocaleDateString("vi-VN") : "",
                    formatMinutes(video.giay),
                  ].filter(Boolean);
                  return (
                    <li key={video.link + index} id={`ref-video-${index + 1}`} className="refVideoItem">
                      {video.anh && /^https:\/\//.test(video.anh)
                        ? <img alt="" loading="lazy" referrerPolicy="no-referrer" src={video.anh} />
                        : <div className="thumbPlaceholder" aria-hidden="true">#{index + 1}</div>}
                      <div className="refVideoInfo">
                        <a className="refVideoTitle" href={video.link} target="_blank" rel="noopener noreferrer">
                          {video.tieuDe || "(không tiêu đề)"}
                        </a>
                        <div className="refVideoMeta">
                          <Badge variant="default">[{index + 1}] {platformLabel}</Badge>
                          {metaParts.length > 0 && <span>{metaParts.join(" · ")}</span>}
                        </div>
                        <div className="refVideoStats">
                          {missingViews ? (
                            <span className="statMuted">Chưa có dữ liệu lượt xem</span>
                          ) : (
                            <span className="statStrong">
                              {formatNumber(video.xem)} lượt xem{video.xemGio ? ` (${formatNumber(video.xemGio)}/giờ)` : ""}
                            </span>
                          )}
                          {video.thich != null && (missingViews || video.thich > 0) && (
                            <span className="ccMuted">{formatNumber(video.thich)} thích</span>
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </Card>
        </section>
      )}
    </div>
  );
}
