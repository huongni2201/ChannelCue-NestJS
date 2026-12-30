import { Button, Card, SectionHeader, cn } from "../components/ui";
import type { CreateDraft } from "../api";
import { FORMATS } from "../storyboard";
import { RESOLUTIONS, type Resolution } from "../../../../../shared/video-script";
import type { CreateController } from "./use-create-video";
import { ANGLE_LABELS } from "./use-product-generation";
import { SourceAssets } from "./source-assets";
import { SourceDuration } from "./source-duration";
import { SourceScript } from "./source-script";

export function StepSource({ c }: { c: CreateController }) {
  const {
    isProduct, patchDraft, toggleReportChip, draft,
    busyAction, productUrl, setProductUrl, productUrlError, angleScripts, fetchFromProductUrl, applyAngleScript,
  } = c;
  return (
    <div className="createStep1Grid">
      <Card>
        <SectionHeader
          title={isProduct ? "Bước 1 · Ảnh & thời lượng" : "Bước 1 · Kịch bản & ảnh tham chiếu video dài"}
          description={
            isProduct
              ? "Tải ít nhất 1 ảnh, chọn cách dùng ảnh và thời lượng 10 / 15 / 30 / 60 giây."
              : "Tải các ảnh tham chiếu (nhân vật, sản phẩm, bối cảnh) để AI tạo ảnh từng scene đồng nhất trước khi tạo video 5–10s."
          }
        />

        {isProduct && (
          <div className="fieldGroup" style={{ marginBottom: 12 }}>
            <label className="ccField">
              Dán link sản phẩm (không bắt buộc)
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <input
                  type="url"
                  value={productUrl}
                  onChange={(e) => setProductUrl(e.target.value)}
                  placeholder="https://shopee.vn/... (Shopee, TikTok Shop, Lazada, Tiki)"
                  style={{ flex: 1 }}
                />
                <Button variant="outline" size="sm" disabled={busyAction === "from-url"} onClick={fetchFromProductUrl}>
                  {busyAction === "from-url" ? "Đang đọc…" : "Lấy thông tin"}
                </Button>
              </div>
            </label>
            {productUrlError && (
              <p className="ccMuted" role="alert" style={{ color: "var(--cc-danger, #dc2626)", marginTop: 4 }}>
                {productUrlError}
              </p>
            )}
            {angleScripts.length > 0 && (
              <div className="modeGrid" style={{ marginTop: 10 }}>
                {angleScripts.map((sc) => (
                  <button
                    key={sc.angle}
                    type="button"
                    className="modeCard"
                    onClick={() => applyAngleScript(sc)}
                  >
                    <span className="modeCardTitle">{ANGLE_LABELS[sc.angle] || sc.angle}</span>
                    <span className="modeCardHint">{sc.hook}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        <SourceAssets c={c} />

        <SourceDuration c={c} />

        <div className="modeGrid" role="radiogroup" aria-label="Nguồn khởi tạo nội dung">
          {[
            { id: "idea" as const, title: "Từ ý tưởng / mô tả", hint: "AI tự lên content từ mô tả & ảnh" },
            { id: "script" as const, title: "Kịch bản có sẵn", hint: "Dán kịch bản sẵn để AI chia cảnh" },
            { id: "report" as const, title: "Từ báo cáo nghiên cứu", hint: "Chọn nỗi đau & góc nội dung đã nghiên cứu" },
          ].map((m) => (
            <button
              key={m.id}
              type="button"
              role="radio"
              aria-checked={draft.sourceMode === m.id}
              className="modeCard"
              onClick={() => patchDraft({ sourceMode: m.id })}
            >
              <span className="modeCardTitle">{m.title}</span>
              <span className="modeCardHint">{m.hint}</span>
            </button>
          ))}
        </div>

        <div className="fieldGrid2">
          <label className="ccField">
            {isProduct ? "Chủ đề / điểm nổi bật" : "Chủ đề video dài"}
            <input
              value={draft.topic}
              onChange={(e) => patchDraft({ topic: e.target.value })}
              placeholder={isProduct ? (draft.imageUse === "scenes" ? "VD: Tour Phú Quốc 3 ngày 2 đêm" : "VD: Bình giữ nhiệt inox 316 chống tràn 12 giờ") : "VD: Hành trình 1 ngày làm việc cùng trợ lý AI cho chủ shop"}
              maxLength={200}
            />
          </label>
          <label className="ccField">
            Khách hàng mục tiêu
            <input value={draft.targetAudience} onChange={(e) => patchDraft({ targetAudience: e.target.value })} placeholder="VD: Dân văn phòng, gia đình trẻ…" maxLength={400} />
          </label>
        </div>

        {draft.sourceMode === "report" && draft.reportBrief && (
          <div className="reportSuggestionsBox">
            {draft.reportBrief.painOptions.length > 0 && (
              <div className="fieldGroup">
                <span className="fieldLabel">Chọn vấn đề khách hay nhắc từ báo cáo</span>
                <div className="chipList">
                  {draft.reportBrief.painOptions.map((item) => (
                    <button
                      key={item}
                      type="button"
                      aria-pressed={draft.selectedPains.includes(item)}
                      className={cn("ccChip", draft.selectedPains.includes(item) && "isActive")}
                      onClick={() => toggleReportChip("pain", item)}
                    >
                      {item}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {draft.reportBrief.angleOptions.length > 0 && (
              <div className="fieldGroup">
                <span className="fieldLabel">Chọn góc nội dung gợi ý từ báo cáo</span>
                <div className="chipList">
                  {draft.reportBrief.angleOptions.map((item) => (
                    <button
                      key={item}
                      type="button"
                      aria-pressed={draft.selectedAngles.includes(item)}
                      className={cn("ccChip", draft.selectedAngles.includes(item) && "isActive")}
                      onClick={() => toggleReportChip("angle", item)}
                    >
                      {item}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {draft.sourceMode === "script" ? (
          <label className="ccField">
            Kịch bản có sẵn
            <textarea rows={5} value={draft.existingScript} onChange={(e) => patchDraft({ existingScript: e.target.value })} placeholder="Dán kịch bản hoàn chỉnh hoặc các gạch đầu dòng…" />
          </label>
        ) : (
          <div className="fieldGrid2">
            <label className="ccField">
              Nỗi đau / vấn đề khách gặp
              <textarea rows={3} value={draft.painPoints} onChange={(e) => patchDraft({ painPoints: e.target.value })} placeholder="Mỗi ý một dòng…" />
            </label>
            <label className="ccField">
              Góc nội dung / phong cách quay
              <textarea rows={3} value={draft.contentAngle} onChange={(e) => patchDraft({ contentAngle: e.target.value })} placeholder="VD: Quay cận chất liệu, ánh sáng tự nhiên, chốt ưu đãi rõ ràng…" />
            </label>
          </div>
        )}

        <div className="fieldGrid">
          <label className="ccField">
            Định dạng khung hình
            <select value={draft.format} onChange={(e) => patchDraft({ format: e.target.value as CreateDraft["format"] })}>
              {FORMATS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
            </select>
          </label>
          {isProduct && (
            <label className="ccField">
              Độ phân giải bản dựng
              <select value={draft.resolution} onChange={(e) => patchDraft({ resolution: Number(e.target.value) as Resolution })}>
                {RESOLUTIONS.map((r) => <option key={r} value={r}>{r}p</option>)}
              </select>
            </label>
          )}
          <label className="ccField">
            Ngôn ngữ
            <select value={draft.language} onChange={(e) => patchDraft({ language: e.target.value as "vi" | "en" })}>
              <option value="vi">Tiếng Việt</option>
              <option value="en">Tiếng Anh</option>
            </select>
          </label>
        </div>
      </Card>

      <SourceScript c={c} />
    </div>
  );
}
