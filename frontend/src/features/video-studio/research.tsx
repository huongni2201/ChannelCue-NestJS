import { useState, type Dispatch, type FormEvent, type SetStateAction } from "react";
import {
  call, extractReportBrief, formatMinutes, formatNumber, PLATFORM_NAMES, searchBody,
  type BrowserAiStatus, type Capabilities, type ReportBrief, type ResearchState, type SearchForm, type SearchResult,
} from "./api";
import { Icon } from "./components/icons";
import { Alert, Badge, Button, Card, cn, SectionHeader } from "./components/ui";
import { RemixForm } from "./remix-form";
import { Report } from "./report";
import { fullDate } from "@/shared/lib/time";

const MODES = [
  { id: "top", title: "Theo top", hint: "Video nhiều xem nhất ngành trong khung ngày" },
  { id: "trend", title: "Theo trend", hint: "Video mới đăng đang lên nhanh nhất (xem/giờ)" },
  { id: "document", title: "Từ tài liệu", hint: "AI đọc tài liệu doanh nghiệp để phân tích thị trường" },
] as const;

const PLATFORMS = Object.entries(PLATFORM_NAMES);

interface Props {
  state: ResearchState;
  setState: Dispatch<SetStateAction<ResearchState>>;
  browserAi?: BrowserAiStatus;
  capabilities?: Capabilities;
  onCreateFromReport: (brief: ReportBrief) => void;
  onOpenLibrary: () => void;
}

export function Research({ state, setState, browserAi, capabilities, onCreateFromReport, onOpenLibrary }: Props) {
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const { form, result, message } = state;
  const setForm = <K extends keyof SearchForm>(key: K, value: SearchForm[K]) =>
    setState((s) => ({ ...s, form: { ...s.form, [key]: value } }));
  const setMessage = (next: { text: string; error?: boolean }) => setState((s) => ({ ...s, message: next }));
  const fail = (e: unknown) => setMessage({ text: (e as Error).message, error: true });
  const platforms = form.platform;
  const aiReady = !!browserAi?.ready;
  const providerLabel = browserAi?.providerLabel || browserAi?.provider || "AI nghiên cứu";

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!platforms.length) return setMessage({ text: "Chọn ít nhất một nền tảng", error: true });
    if (!aiReady) return setMessage({ text: browserAi?.problem || "Chưa cấu hình AI", error: true });
    setBusy(true);
    setState((s) => ({ ...s, result: null, message: { text: `Đang dùng ${providerLabel} để nghiên cứu và lập báo cáo (1–3 phút)…` } }));
    try {
      const j = await call<SearchResult>("search", { ...searchBody({ ...form, platform: platforms }), report: true });
      const usedLabel = browserAi?.providers?.find((p) => p.id === j.provider)?.label || (j.provider === browserAi?.provider ? providerLabel : j.provider) || providerLabel;
      setState((s) => ({
        ...s,
        result: { ...j, topic: form.keywords.trim(), frame: form.frame },
        message: {
          text: `Đã lập báo cáo qua ${usedLabel}${j.items.length ? ` kèm ${j.items.length} video tham khảo` : ""}.`,
        },
      }));
    } catch (e) { fail(e); }
    setBusy(false);
  }

  async function copyReport() {
    try {
      await navigator.clipboard.writeText(result?.report?.text || "");
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setMessage({ text: "Không chép được báo cáo vào khay nhớ tạm.", error: true });
    }
  }

  const handleCreateFromReport = () => {
    if (!result) return;
    const brief = extractReportBrief(result.report?.text || "", result.topic);
    onCreateFromReport(brief);
  };

  const report = result?.report;
  return (
    <div className="pageStack">
      <Card>
        <SectionHeader
          title="Nghiên cứu thị trường"
          description="Dùng AI đã chọn để nghiên cứu và lập báo cáo."
        />

        <form onSubmit={submit} className="formStack">
          <div className="fieldGrid2">
            <label className="ccField">
              Ngành hoặc sản phẩm
              <input value={form.keywords} onChange={(e) => setForm("keywords", e.target.value)} placeholder="VD: máy lọc nước gia đình" maxLength={200} required />
            </label>
            <label className="ccField">
              Khu vực
              <input value={form.region} onChange={(e) => setForm("region", e.target.value)} placeholder="Toàn quốc" maxLength={200} />
            </label>
            <label className="ccField">
              Đối thủ đã biết (không bắt buộc)
              <input value={form.competitors} onChange={(e) => setForm("competitors", e.target.value)} placeholder="VD: Karofi, Kangaroo" maxLength={300} />
            </label>
            <label className="ccField">
              Thương hiệu của bạn
              <input value={form.brand} onChange={(e) => setForm("brand", e.target.value)} placeholder="Để AI không xếp bạn vào đối thủ" maxLength={200} />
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
                  aria-checked={form.direction === m.id}
                  className="modeCard"
                  onClick={() => setForm("direction", m.id)}
                >
                  <span className="modeCardTitle">{m.title}</span>
                  <span className="modeCardHint">{m.hint}</span>
                </button>
              ))}
            </div>
          </div>

          {form.direction === "document" && (
            <label className="ccField">
              Tài liệu doanh nghiệp (giới thiệu, sản phẩm, bảng giá…)
              <textarea
                rows={4}
                maxLength={6000}
                value={form.documents}
                onChange={(e) => setForm("documents", e.target.value)}
                placeholder="Dán mô tả sản phẩm, lợi thế, bảng giá hoặc câu hỏi thường gặp…"
              />
            </label>
          )}

          <div className="fieldGrid">
            <label className="ccField">
              Ngày đăng
              <select value={form.frame} onChange={(e) => setForm("frame", Number(e.target.value))}>
                <option value={3}>3 ngày qua</option>
                <option value={7}>7 ngày qua</option>
                <option value={30}>30 ngày qua</option>
                <option value={90}>90 ngày qua</option>
                <option value={365}>1 năm qua</option>
              </select>
            </label>
            <label className="ccField">
              Độ dài video
              <select value={form.duration} onChange={(e) => setForm("duration", e.target.value)}>
                <option value="all">Mọi độ dài</option>
                <option value="short">Dưới 1 phút</option>
                <option value="medium">1–3 phút</option>
                <option value="length">Trên 3 phút</option>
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
                      onChange={(e) => setForm("platform", e.target.checked ? [...form.platform, id] : form.platform.filter((x) => x !== id))}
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
              Đang dùng AI: <b>{providerLabel}</b>{browserAi?.accountLabel ? ` (${browserAi.accountLabel})` : ""}.
            </Alert>
          ) : (
            <Alert variant="warning">
              Chưa cấu hình AI ({browserAi?.problem || "kiểm tra nhà cung cấp ở Cài đặt"}).
            </Alert>
          )}
        </form>

        {message.text && <Alert variant={message.error ? "error" : "info"}>{message.text}</Alert>}

        {!!result?.platformError?.length && (
          <details className="ccDetails">
            <summary className="ccDetailsSummary">
              <span>{result.platformError.length} lượt tìm gặp lỗi</span>
              <Icon name="chevronDown" size={15} className="ccDetailsChevron" />
            </summary>
            <div className="ccDetailsBody">
              <ul style={{ margin: 0, paddingLeft: 18 }}>
                {result.platformError.map((error, index) => <li key={index} className="ccMuted">{error}</li>)}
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
                  {report?.text && (
                    <Button variant="outline" size="sm" onClick={copyReport}>
                      <Icon name={copied ? "check" : "copy"} size={14} />
                      {copied ? "Đã chép" : "Chép báo cáo"}
                    </Button>
                  )}
                </>
              }
            />
            <div className="reportBody">
              {report?.text
                ? <Report markdown={report.text} videos={result.items} />
                : <Alert variant="warning">Không viết được báo cáo{report?.error ? `: ${report.error}` : ""}. Danh sách video bên cạnh vẫn dùng được.</Alert>}
            </div>
          </Card>

          <Card>
            <SectionHeader
              as="h3"
              title={`Video tham khảo (${result.items.length})`}
              description="Link video thật tìm được từ báo cáo nghiên cứu."
            />
            {result.items.length === 0 ? (
              <div className="emptyState">AI chưa kèm link video cụ thể trong lượt này — bạn vẫn có thể bấm “Tạo video từ báo cáo” ở bên cạnh.</div>
            ) : (
              <ol className="refVideoList">
                {result.items.map((video, index) => {
                  const missingViews = video.views == null;
                  const platformLabel = PLATFORM_NAMES[video.platform || ""] || video.platform || "";
                  const metaParts = [
                    video.channel,
                    video.date ? fullDate(video.date) : "",
                    formatMinutes(video.seconds),
                  ].filter(Boolean);
                  return (
                    <li key={video.link + index} id={`ref-video-${index + 1}`} className="refVideoItem">
                      {video.image && /^https:\/\//.test(video.image)
                        ? <img alt="" loading="lazy" referrerPolicy="no-referrer" src={video.image} />
                        : <div className="thumbPlaceholder" aria-hidden="true">#{index + 1}</div>}
                      <div className="refVideoInfo">
                        <a className="refVideoTitle" href={video.link} target="_blank" rel="noopener noreferrer">
                          {video.title || "(không tiêu đề)"}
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
                              {formatNumber(video.views)} lượt xem{video.viewsPerHour ? ` (${formatNumber(video.viewsPerHour)}/giờ)` : ""}
                            </span>
                          )}
                          {video.likes != null && (missingViews || video.likes > 0) && (
                            <span className="ccMuted">{formatNumber(video.likes)} thích</span>
                          )}
                        </div>
                        {/* yt-dlp không có bộ tải cho Kuaishou. */}
                        {video.platform !== "kuaishou" && <RemixForm link={video.link} frame={result.frame} capabilities={capabilities} onOpenLibrary={onOpenLibrary} />}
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
