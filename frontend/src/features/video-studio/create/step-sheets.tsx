import { Icon } from "../components/icons";
import { Alert, Badge, Button, Card, cn, SectionHeader } from "../components/ui";
import { rel } from "../api";
import { sheetStale } from "../storyboard";
import { statusBadge } from "./status-badge";
import type { CreateController } from "./use-create-video";

export function StepSheets({ c }: { c: CreateController }) {
  const { busyAction, sheetUploadRef, uploadSheetTargetRef, canAiImage, expectedGrid, gridLabel, scenesPerSheet, expectedSheets, expectedProductScenes, selectedScene, sheetsReady, productTilesReady, patchDraft, generateStoryboardSheet, generateAllStoryboardSheets, draft } = c;
  return (
    <Card>
      <SectionHeader
        title={`Bước 3 · Tạo ${expectedSheets > 1 ? `${expectedSheets} bảng` : "bảng"} ảnh Storyboard ${gridLabel} (${draft.productDuration}s · ${draft.scenes.length} cảnh)`}
        description={`AI dùng ảnh của bạn để tạo ảnh lưới ${gridLabel}. Ảnh này sẽ được gửi kèm prompt video cho AI video ở bước sau.`}
        actions={
          <Button
            variant="default"
            size="sm"
            disabled={!canAiImage || busyAction.startsWith("sheet-")}
            onClick={generateAllStoryboardSheets}
          >
            <Icon name="sparkles" size={14} />
            {busyAction.startsWith("sheet-")
              ? `Đang tạo storyboard ${gridLabel}…`
              : expectedSheets > 1
                ? `Tạo cả ${expectedSheets} bảng ${gridLabel} (${expectedProductScenes} cảnh)`
                : `Tạo ảnh Storyboard ${gridLabel} (${expectedProductScenes} cảnh)`}
          </Button>
        }
      />

      <div className="fieldGroup">
        <div className="phaseHead">
          <span className="fieldLabel">Tiến độ storyboard {gridLabel}</span>
          <Badge variant={productTilesReady === draft.scenes.length && draft.scenes.length > 0 ? "ok" : "default"}>
            {sheetsReady}/{expectedSheets} bảng · {productTilesReady}/{draft.scenes.length} cảnh sẵn sàng
          </Badge>
        </div>
        <progress
          className="ccProgress"
          value={busyAction.startsWith("sheet-") ? undefined : productTilesReady}
          max={Math.max(1, draft.scenes.length)}
          aria-label={`Tiến độ tạo ảnh storyboard ${gridLabel}`}
        />
      </div>

      {Array.from({ length: expectedSheets }, (_, idx) => {
        const sheetIndex = idx;
        const sheet = draft.storyboardSheets[sheetIndex] || { sheetIndex, status: "idle" as const };
        const sheetScenes = draft.scenes.slice(sheetIndex * scenesPerSheet, (sheetIndex + 1) * scenesPerSheet);
        const startNo = sheetIndex * scenesPerSheet + 1;
        const endNo = Math.min((sheetIndex + 1) * scenesPerSheet, draft.scenes.length);
        return (
          <div key={sheetIndex} className="sheetPanel">
            <div className="sheetHeader">
              <div className="sceneTitleGroup">
                <strong className="ccH3">Storyboard #{sheetIndex + 1} · Lưới {gridLabel} (Cảnh {startNo}–{endNo})</strong>
                {statusBadge(
                  sheet.status === "generating" ? "preparing" : sheet.status,
                  `Đã tạo & cắt ${scenesPerSheet} ô`,
                  "Chưa tạo",
                )}
              </div>
              <div className="ccActions">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busyAction === `sheet-${sheetIndex}`}
                  onClick={() => {
                    uploadSheetTargetRef.current = sheetIndex;
                    sheetUploadRef.current?.click();
                  }}
                >
                  <Icon name="upload" size={13} />
                  Tải ảnh {gridLabel} có sẵn để cắt
                </Button>
                <Button
                  variant="default"
                  size="sm"
                  disabled={!canAiImage || busyAction === `sheet-${sheetIndex}` || draft.storyboardSheets[sheetIndex]?.status === "generating"}
                  onClick={() => void generateStoryboardSheet(sheetIndex)}
                >
                  <Icon name="grid" size={13} />
                  {busyAction === `sheet-${sheetIndex}` ? "Đang tạo & cắt…" : sheet.url ? `Tạo lại bảng ${gridLabel}` : `Tạo ảnh ${gridLabel} bằng Browser AI`}
                </Button>
              </div>
            </div>

            {sheetStale(draft, sheetIndex) && <Alert>Cảnh trong bảng này đã đổi ảnh. Tạo lại bảng để dùng ảnh mới.</Alert>}
            {sheet.error && <Alert variant="error">Lỗi Bảng {sheetIndex + 1}: {sheet.error}</Alert>}

            <div className="sheetGridWrap">
              <div className="sheetMasterPreview">
                {sheet.url ? (
                  <img src={rel(sheet.url)} alt={`Storyboard ${gridLabel} Bảng ${sheetIndex + 1}`} />
                ) : (
                  <div className="sheetMasterEmpty">
                    <Icon name="grid" size={24} />
                    <span>Ảnh Storyboard {gridLabel} (Bảng {sheetIndex + 1})</span>
                    <small>Bấm “Tạo ảnh {gridLabel} bằng Browser AI” để tạo lưới {scenesPerSheet} khung từ ảnh của bạn và cắt tự động.</small>
                  </div>
                )}
              </div>

              <div className="grid4x4" style={{ gridTemplateColumns: `repeat(${expectedGrid}, minmax(0, 1fr))` }} role="group" aria-label={`${scenesPerSheet} cảnh cắt từ Bảng ${sheetIndex + 1}`}>
                {sheetScenes.map((sc, tileIdx) => {
                  const globalNo = sheetIndex * scenesPerSheet + tileIdx + 1;
                  const active = selectedScene?.id === sc.id;
                  return (
                    <button
                      key={sc.id}
                      type="button"
                      className={cn("grid4x4Cell", active && "isActive")}
                      onClick={() => patchDraft({ selectedSceneId: sc.id })}
                      title={`Cảnh ${globalNo}: ${sc.visualPrompt}`}
                    >
                      {sc.mediaUrl ? (
                        <img src={rel(sc.mediaUrl)} alt={`Cảnh ${globalNo}`} />
                      ) : (
                        <span className="grid4x4CellEmpty">{sc.visualPrompt || `Ô ${globalNo}`}</span>
                      )}
                      <span className="grid4x4Badge">#{globalNo}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        );
      })}

      <div className="stepFooter">
        <Button variant="outline" onClick={() => patchDraft({ step: 2 })}>
          <Icon name="arrowLeft" size={15} />
          Quay lại duyệt cảnh
        </Button>
        <Button variant="default" onClick={() => patchDraft({ step: 4 })}>
          Sang bước Video AI
          <Icon name="arrowRight" size={15} />
        </Button>
      </div>
    </Card>
  );
}
