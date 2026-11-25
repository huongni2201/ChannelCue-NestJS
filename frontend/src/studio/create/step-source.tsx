import { Icon } from "../components/icons";
import { Badge, Button, Card, cn, SectionHeader } from "../components/ui";
import { rel, type CreateDraft } from "../api";
import { PRODUCT_DURATIONS, LONG_DURATION_PRESETS, LONG_SCENE_DURATIONS, FORMATS } from "../storyboard";
import type { CreateController } from "./use-create-video";

export function StepSource({ c }: { c: CreateController }) {
  const { busyAction, productInputRef, canAiScript, isProduct, imageAssets, gridLabel, expectedSheets, expectedProductScenes, patchDraft, changeProductDuration, removeAsset, toggleReportChip, generateScript, generateStoryboard, draft } = c;
  return (
    <div className="createStep1Grid">
      <Card>
        <SectionHeader
          title={isProduct ? "Bước 1 · Ảnh mẫu sản phẩm & thời lượng" : "Bước 1 · Kịch bản & ảnh tham chiếu video dài"}
          description={
            isProduct
              ? "Tải ảnh mẫu sản phẩm (bắt buộc) và chọn thời lượng 10 / 15 / 30 / 60 giây."
              : "Tải các ảnh tham chiếu (nhân vật, sản phẩm, bối cảnh) để AI tạo ảnh từng scene đồng nhất trước khi tạo video 5–10s."
          }
        />

        {/* PRODUCT SAMPLE IMAGE (REQUIRED) OR LONG VIDEO REFERENCE IMAGES */}
        <div className="assetUploadPanel" style={{ paddingTop: 0, borderTop: 0 }}>
          <div
            className={cn(
              "assetDropZone",
              isProduct && imageAssets.length === 0 && "assetDropZone--required",
              imageAssets.length > 0 && "assetDropZone--ready",
            )}
          >
            <div className="ccSectionTitles">
              <strong className="ccH3">
                {isProduct ? "Ảnh mẫu sản phẩm (Bắt buộc)" : "Ảnh tham chiếu nhân vật / bối cảnh / sản phẩm"}
                {" "}
                {isProduct ? (
                  <Badge variant={imageAssets.length > 0 ? "ok" : "warn"}>
                    {imageAssets.length > 0 ? `Đã có ${imageAssets.length} ảnh mẫu` : "Bắt buộc"}
                  </Badge>
                ) : (
                  <Badge variant={imageAssets.length > 0 ? "ok" : "default"}>
                    {imageAssets.length > 0 ? `${imageAssets.length} ảnh tham chiếu` : "Khuyên dùng"}
                  </Badge>
                )}
              </strong>
              <p className="ccMuted">
                {isProduct
                  ? `AI sẽ đọc ảnh mẫu để lên content chuẩn sản phẩm và tạo ảnh Storyboard ${gridLabel} giữ đúng ngoại hình.`
                  : "Các ảnh tham chiếu sẽ được ghép cùng mô tả mỗi scene để tạo ảnh phân cảnh đồng nhất."}
              </p>
            </div>
            <div className="ccActions">
              <Button variant={isProduct && imageAssets.length === 0 ? "default" : "outline"} size="sm" disabled={busyAction === "upload"} onClick={() => productInputRef.current?.click()}>
                <Icon name="upload" size={14} />
                {isProduct ? "Tải ảnh mẫu sản phẩm" : "Thêm ảnh tham chiếu"}
              </Button>
            </div>
          </div>
          {draft.assets.length > 0 && (
            <div className="assetTray">
              {draft.assets.map((asset) => (
                <div key={asset.id} className="assetCard">
                  {asset.kind === "video"
                    ? <video src={rel(asset.url)} muted preload="metadata" />
                    : <img src={rel(asset.url)} alt={asset.name} />}
                  <button type="button" className="assetRemoveBtn" aria-label={`Xoá ${asset.name}`} onClick={() => removeAsset(asset.id)}>
                    <Icon name="x" size={13} />
                  </button>
                  <div className="assetMeta">
                    <span className="assetTypeTag">{asset.kind === "logo" ? "Logo" : asset.kind === "video" ? "Clip" : isProduct ? "Ảnh mẫu" : "Tham chiếu"}</span>
                    <span className="assetName" title={asset.name}>{asset.name}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* DURATION PICKER */}
        {isProduct ? (
          <fieldset className="ccFieldset">
            <legend className="fieldLabel">Chọn thời lượng video sản phẩm</legend>
            <div className="durationGrid" role="radiogroup" aria-label="Thời lượng video sản phẩm">
              {PRODUCT_DURATIONS.map((opt) => (
                <button
                  key={opt.sec}
                  type="button"
                  role="radio"
                  aria-checked={draft.productDuration === opt.sec}
                  className="durationCard"
                  onClick={() => changeProductDuration(opt.sec)}
                >
                  <span className="durationVal">{opt.sec} giây</span>
                  <span className="durationHint">{opt.hint}</span>
                </button>
              ))}
            </div>
          </fieldset>
        ) : (
          <div className="fieldGrid2">
            <fieldset className="ccFieldset">
              <legend className="fieldLabel">Tổng thời lượng video dài (giây)</legend>
              <div className="chipList">
                {LONG_DURATION_PRESETS.map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    aria-pressed={draft.longTargetDuration === sec}
                    className={cn("ccChip", draft.longTargetDuration === sec && "isActive")}
                    onClick={() => patchDraft({ longTargetDuration: sec, targetDuration: sec })}
                  >
                    {sec >= 60 ? `${sec / 60} phút (${sec}s)` : `${sec}s`}
                  </button>
                ))}
              </div>
            </fieldset>
            <fieldset className="ccFieldset">
              <legend className="fieldLabel">Thời lượng mỗi scene (5–10 giây)</legend>
              <div className="chipList">
                {LONG_SCENE_DURATIONS.map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    aria-pressed={draft.longSceneDuration === sec}
                    className={cn("ccChip", draft.longSceneDuration === sec && "isActive")}
                    onClick={() => patchDraft({ longSceneDuration: sec })}
                  >
                    {sec}s / scene
                  </button>
                ))}
              </div>
              <span className="ccMuted">
                Ước tính: khoảng <b>{Math.max(3, Math.round(draft.longTargetDuration / draft.longSceneDuration))} scene</b> (mỗi scene tạo 1 ảnh → 1 video {draft.longSceneDuration}s).
              </span>
            </fieldset>
          </div>
        )}

        <div className="modeGrid" role="radiogroup" aria-label="Nguồn khởi tạo nội dung">
          {[
            { id: "idea" as const, title: "Từ ý tưởng / mô tả", hint: "AI tự lên content từ mô tả & ảnh mẫu" },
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
            {isProduct ? "Tên sản phẩm / điểm nổi bật" : "Chủ đề video dài"}
            <input
              value={draft.topic}
              onChange={(e) => patchDraft({ topic: e.target.value })}
              placeholder={isProduct ? "VD: Bình giữ nhiệt inox 316 chống tràn 12 giờ" : "VD: Hành trình 1 ngày làm việc cùng trợ lý AI cho chủ shop"}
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
          <label className="ccField">
            Ngôn ngữ
            <select value={draft.language} onChange={(e) => patchDraft({ language: e.target.value as "vi" | "en" })}>
              <option value="vi">Tiếng Việt</option>
              <option value="en">Tiếng Anh</option>
            </select>
          </label>
        </div>
      </Card>

      <Card>
        <SectionHeader
          title="Nội dung & kịch bản"
          description={
            isProduct
              ? `AI xem ảnh mẫu để lên content chuẩn cho video ${draft.productDuration}s (${expectedSheets === 2 ? `2 storyboard ${gridLabel} = ${expectedProductScenes} cảnh` : `1 storyboard ${gridLabel} = ${expectedProductScenes} cảnh`}).`
              : "Chỉnh sửa dàn ý / lời thoại trước khi AI tách thành các phân cảnh 5–10 giây."
          }
          actions={
            <Button variant="outline" size="sm" disabled={busyAction === "script" || !canAiScript} onClick={generateScript}>
              <Icon name="sparkles" size={14} />
              {busyAction === "script" ? "AI đang lên content…" : isProduct ? "AI lên content từ ảnh mẫu" : "AI đề xuất kịch bản"}
            </Button>
          }
        />
        <label className="ccField">
          Câu mở (Hook)
          <textarea rows={2} value={draft.scriptHook} onChange={(e) => patchDraft({ scriptHook: e.target.value })} placeholder="Câu mở gây chú ý ngay trong những giây đầu…" />
        </label>
        <label className="ccField">
          Nội dung chính (mỗi ý xuống dòng để dễ tách cảnh)
          <textarea rows={7} value={draft.scriptBody} onChange={(e) => patchDraft({ scriptBody: e.target.value })} placeholder="Ý 1: Tình huống / mở đầu&#10;Ý 2: Trình bày chi tiết / diễn biến&#10;Ý 3: Điểm khác biệt & kết quả…" />
        </label>
        <label className="ccField">
          Lời kết & kêu gọi hành động (CTA)
          <textarea rows={2} value={draft.scriptCta} onChange={(e) => patchDraft({ scriptCta: e.target.value })} placeholder="Nhắn tin ngay để nhận tư vấn và báo giá chi tiết." />
        </label>
        <div className="stepFooter">
          <Button variant="default" disabled={busyAction === "storyboard"} onClick={generateStoryboard}>
            <Icon name="layers" size={15} />
            {busyAction === "storyboard"
              ? "Đang tạo danh sách cảnh…"
              : isProduct
                ? `Tạo storyboard ${expectedProductScenes} cảnh (${expectedSheets}× ${gridLabel})`
                : "AI tạo danh sách scene (5–10s)"}
            <Icon name="arrowRight" size={15} />
          </Button>
        </div>
      </Card>
    </div>
  );
}
