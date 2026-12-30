import { Icon } from "../components/icons";
import { rel } from "../api";
import { scenePhotos } from "../storyboard";
import { Alert, Badge, Button, Card, cn, SectionHeader } from "../components/ui";
import type { CreateController } from "./use-create-video";

export function StepScenes({ c }: { c: CreateController }) {
  const { activeSheetTab, setActiveSheetTab, isProduct, isLong, imageAssets, expectedGrid, gridLabel, scenesPerSheet, expectedSheets, totalDuration, selectedScene, patchDraft, updateScene, toggleSceneRef, addScene, duplicateScene, deleteScene, moveScene, visibleProductStart, visibleProductScenes, draft } = c;
  const manyScenes = isProduct && draft.imageUse === "scenes";
  const photos = manyScenes ? scenePhotos(draft) : [];
  const unused = manyScenes ? imageAssets.filter((a) => !photos.includes(a)) : [];
  return (
    <Card>
      <SectionHeader
        title={
          isProduct
            ? `Bước 2 · Duyệt ${draft.scenes.length} cảnh (${expectedSheets} bảng storyboard ${gridLabel} · ${totalDuration}s)`
            : `Bước 2 · Duyệt ${draft.scenes.length} scene video dài (tổng ~${totalDuration}s)`
        }
        description={
          isProduct
            ? `Kiểm tra lời thoại, mô tả từng ô và prompt video của từng cảnh — prompt này sẽ được gửi cho AI video kèm ảnh storyboard ${gridLabel}.`
            : "Mỗi scene kéo dài 5–10 giây, gắn ảnh tham chiếu, prompt ảnh phân cảnh và prompt chuyển động video."
        }
        actions={
          <Button variant="outline" size="sm" onClick={addScene}>
            <Icon name="plus" size={14} />
            Thêm scene
          </Button>
        }
      />

      {draft.scenes.length > 0 && unused.length > 0 && (
        <Alert>{unused.length} ảnh chưa dùng trong cảnh nào: {unused.map((a) => a.name).join(", ")}.</Alert>
      )}

      {/* Video sản phẩm nhiều clip: chọn bảng, rồi nhảy tới cảnh */}
      {isProduct && draft.scenes.length > 0 && (
        <>
          {expectedSheets > 1 && (
            <div className="sheetTabRow" role="tablist" aria-label="Chọn bảng storyboard">
              {Array.from({ length: expectedSheets }, (_, idx) => (
                <button
                  key={idx}
                  type="button"
                  role="tab"
                  aria-selected={activeSheetTab === idx}
                  className={cn("sheetTabBtn", activeSheetTab === idx && "isActive")}
                  onClick={() => setActiveSheetTab(idx)}
                >
                  <Icon name="grid" size={14} />
                  Bảng {idx + 1} · Cảnh {idx * scenesPerSheet + 1}–{Math.min((idx + 1) * scenesPerSheet, draft.scenes.length)}
                </button>
              ))}
            </div>
          )}
          <div className="previewSceneNav" role="group" aria-label="Nhảy nhanh tới cảnh">
            {visibleProductScenes.map((s, localIdx) => {
              const globalIdx = visibleProductStart + localIdx;
              return (
                <button
                  key={s.id}
                  type="button"
                  aria-pressed={s.id === selectedScene?.id}
                  className={cn("sceneDot", s.id === selectedScene?.id && "isActive")}
                  onClick={() => patchDraft({ selectedSceneId: s.id })}
                >
                  C{globalIdx + 1}
                </button>
              );
            })}
          </div>
        </>
      )}

      {draft.scenes.length === 0 ? (
        <div className="emptyState">Chưa có scene nào. Quay lại Bước 1 để AI tạo tự động hoặc bấm “Thêm scene”.</div>
      ) : (
        <div className="sceneList">
          {(isProduct ? visibleProductScenes : draft.scenes).map((scene, localIndex) => {
            const index = isProduct ? visibleProductStart + localIndex : localIndex;
            const active = selectedScene?.id === scene.id;
            const rowNum = Math.floor((index % scenesPerSheet) / expectedGrid) + 1;
            const colNum = (index % expectedGrid) + 1;
            return (
              <div
                key={scene.id}
                className={cn("sceneCard", active && "isActive")}
                onClick={() => patchDraft({ selectedSceneId: scene.id })}
              >
                <div className="sceneHead">
                  <div className="sceneTitleGroup">
                    <Badge variant={active ? "info" : "default"}>
                      {isProduct ? `Cảnh ${index + 1} · Ô (${rowNum},${colNum})` : `Scene ${index + 1}`}
                    </Badge>
                    {isProduct && expectedSheets > 1 && (
                      <Badge variant="default">Bảng {Math.floor(index / scenesPerSheet) + 1}</Badge>
                    )}
                    <label className="sceneDurationPill" onClick={(e) => e.stopPropagation()}>
                      <Icon name="clock" size={13} />
                      <input
                        type="number"
                        min={isLong ? 5 : 0.4}
                        max={isLong ? 10 : 25}
                        step={isLong ? 1 : 0.1}
                        value={scene.duration}
                        aria-label={`Thời lượng cảnh ${index + 1} (giây)`}
                        onChange={(e) => {
                          const raw = Number(e.target.value);
                          const clamped = isLong
                            ? Math.max(5, Math.min(10, Math.round(raw || 6)))
                            : Math.max(0.4, Math.min(25, Number((raw || 1).toFixed(2))));
                          updateScene(scene.id, { duration: clamped });
                        }}
                      />
                      <span>giây</span>
                    </label>
                  </div>
                  <div className="sceneControls">
                    <div className="sceneActionGroup">
                      <Button variant="ghost" size="icon" disabled={index === 0} title="Đưa lên" aria-label={`Đưa cảnh ${index + 1} lên`} onClick={(e) => { e.stopPropagation(); moveScene(scene.id, -1); }}>
                        <Icon name="arrowUp" size={14} />
                      </Button>
                      <Button variant="ghost" size="icon" disabled={index === draft.scenes.length - 1} title="Đưa xuống" aria-label={`Đưa cảnh ${index + 1} xuống`} onClick={(e) => { e.stopPropagation(); moveScene(scene.id, 1); }}>
                        <Icon name="arrowDown" size={14} />
                      </Button>
                    </div>
                    <Button variant="outline" size="sm" onClick={(e) => { e.stopPropagation(); duplicateScene(scene); }}>
                      <Icon name="copy" size={13} />
                      Nhân bản
                    </Button>
                    <Button variant="destructive" size="icon" disabled={draft.scenes.length <= 1} title="Xoá scene" aria-label={`Xoá cảnh ${index + 1}`} onClick={(e) => { e.stopPropagation(); deleteScene(scene.id); }}>
                      <Icon name="trash" size={14} />
                    </Button>
                  </div>
                </div>

                <div className="sceneBody">
                  <label className="ccField">
                    <span className="sceneFieldLabel">
                      <Icon name="film" size={13} />
                      Lời thoại đọc
                    </span>
                    <textarea
                      rows={2}
                      value={scene.narration}
                      onChange={(e) => updateScene(scene.id, { narration: e.target.value })}
                      placeholder="Nhập lời thoại đọc cho cảnh này (để trống nếu là cảnh chuyển nhanh)…"
                    />
                  </label>

                  <div className="scenePromptGrid">
                    <label className="ccField">
                      <span className="sceneFieldLabel">
                        <Icon name="image" size={13} />
                        {isLong ? "Prompt tạo ảnh phân cảnh" : `Mô tả ảnh ô storyboard ${gridLabel}`}
                      </span>
                      <textarea
                        rows={3}
                        value={scene.visualPrompt}
                        onChange={(e) => updateScene(scene.id, { visualPrompt: e.target.value })}
                        placeholder="Mô tả chi tiết góc máy, ánh sáng, sản phẩm / nhân vật…"
                      />
                    </label>

                    <label className="ccField">
                      <span className="sceneFieldLabel">
                        <Icon name="video" size={13} />
                        {isLong ? `Prompt chuyển động video (${scene.duration}s)` : `Prompt video cảnh này (${scene.duration}s)`}
                      </span>
                      <textarea
                        rows={3}
                        value={scene.motionPrompt || ""}
                        onChange={(e) => updateScene(scene.id, { motionPrompt: e.target.value })}
                        placeholder="VD: Máy quay tiến chậm lại gần sản phẩm, ánh sáng chuyển nhẹ…"
                      />
                    </label>
                  </div>

                  {manyScenes && imageAssets.length > 0 && (
                    <div className="sceneRefBar" onClick={(e) => e.stopPropagation()}>
                      <span className="sceneFieldLabel">
                        <Icon name="image" size={13} />
                        Ảnh dùng cho cảnh này
                      </span>
                      <div className="chipList" role="group" aria-label={`Ảnh dùng cho cảnh ${index + 1}`}>
                        {imageAssets.map((a) => {
                          const on = photos[index]?.id === a.id;
                          return (
                            <button key={a.id} type="button" aria-pressed={on} aria-label={a.name} title={a.name} className={cn("scenePhoto", on && "isActive")} onClick={() => updateScene(scene.id, { refAssetIds: [a.id] })}>
                              <img src={rel(a.url)} alt="" loading="lazy" />
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {isLong && imageAssets.length > 0 && (
                    <div className="sceneRefBar" onClick={(e) => e.stopPropagation()}>
                      <span className="sceneFieldLabel">
                        <Icon name="layers" size={13} />
                        Ảnh tham chiếu áp dụng cho scene này
                      </span>
                      <div className="chipList">
                        {imageAssets.map((a) => {
                          const on = (scene.refAssetIds || []).includes(a.id);
                          return (
                            <button
                              key={a.id}
                              type="button"
                              aria-pressed={on}
                              className={cn("ccChip", on && "isActive")}
                              onClick={() => toggleSceneRef(scene.id, a.id)}
                            >
                              {on && <Icon name="check" size={12} />}
                              {a.name}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="stepFooter">
        <Button variant="outline" onClick={() => patchDraft({ step: 1 })}>
          <Icon name="arrowLeft" size={15} />
          Quay lại Bước 1
        </Button>
        <Button variant="default" disabled={!draft.scenes.length} onClick={() => patchDraft({ step: 3 })}>
          {isProduct
            ? (expectedSheets > 1 ? `Sang bước tạo ${expectedSheets} bảng Storyboard ${gridLabel}` : `Sang bước tạo ảnh Storyboard ${gridLabel}`)
            : "Sang Bước 3: Tạo ảnh → Tạo video"}
          <Icon name="arrowRight" size={15} />
        </Button>
      </div>
    </Card>
  );
}
