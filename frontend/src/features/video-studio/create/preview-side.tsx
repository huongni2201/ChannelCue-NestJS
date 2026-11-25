import { Icon } from "../components/icons";
import { Badge, Button, Card, cn, SectionHeader } from "../components/ui";
import { rel } from "../api";
import type { CreateController } from "./use-create-video";

export function PreviewSide({ c }: { c: CreateController }) {
  const { longPreviewTab, setLongPreviewTab, isLong, logoAsset, totalDuration, selectedScene, patchDraft, aspectClass, draft } = c;
  return (
    <aside className="splitSide">
      <Card className="previewSticky">
        <SectionHeader
          as="h3"
          title={draft.step === 4 && draft.exportedFile ? "Video đã xuất" : "Xem trước cảnh"}
          actions={<Badge variant="default">{draft.format} · {totalDuration}s</Badge>}
        />

        {draft.step === 4 && draft.exportedFile ? (
          <div className={`previewStage ${aspectClass}`}>
            <video key={draft.exportedFile} src={rel(draft.exportedFile)} controls playsInline />
          </div>
        ) : selectedScene ? (
          <>
            {isLong && (selectedScene.sceneImageUrl || selectedScene.sceneVideoUrl) && (
              <div className="previewToggleRow" role="group" aria-label="Chế độ xem trước scene">
                <Button variant={longPreviewTab === "image" ? "default" : "outline"} size="sm" onClick={() => setLongPreviewTab("image")}>
                  Ảnh phân cảnh
                </Button>
                <Button variant={longPreviewTab === "video" ? "default" : "outline"} size="sm" onClick={() => setLongPreviewTab("video")}>
                  Video ({selectedScene.duration}s)
                </Button>
              </div>
            )}
            <div className={`previewStage ${aspectClass}`}>
              {(() => {
                const showLongVideo = isLong && longPreviewTab === "video" && selectedScene.sceneVideoUrl;
                const showLongImage = isLong && (longPreviewTab === "image" || !selectedScene.sceneVideoUrl) && selectedScene.sceneImageUrl;
                if (showLongVideo) {
                  return <video key={selectedScene.sceneVideoUrl} src={rel(selectedScene.sceneVideoUrl!)} controls muted playsInline />;
                }
                if (showLongImage) {
                  return <img src={rel(selectedScene.sceneImageUrl!)} alt={selectedScene.visualPrompt} />;
                }
                if (selectedScene.mediaUrl) {
                  return selectedScene.mediaKind === "video"
                    ? <video key={selectedScene.mediaUrl} src={rel(selectedScene.mediaUrl)} controls muted playsInline />
                    : <img src={rel(selectedScene.mediaUrl)} alt={selectedScene.visualPrompt} />;
                }
                return (
                  <div className="previewEmpty">
                    <Icon name="film" size={24} />
                    <span>Cảnh chưa có hình/clip</span>
                    <small>{selectedScene.visualPrompt || "Hoàn tất Bước 3 để tạo hình ảnh / video cho cảnh này."}</small>
                  </div>
                );
              })()}
              {logoAsset && <img className="previewLogo" src={rel(logoAsset.url)} alt="Logo" />}
              {draft.includeSubtitles && selectedScene.narration && <div className="previewSub">{selectedScene.narration}</div>}
            </div>
            <div className="previewSceneNav" role="group" aria-label="Chọn cảnh xem trước">
              {draft.scenes.map((s, idx) => (
                <button
                  key={s.id}
                  type="button"
                  aria-pressed={s.id === selectedScene.id}
                  className={cn("sceneDot", s.id === selectedScene.id && "isActive")}
                  onClick={() => patchDraft({ selectedSceneId: s.id })}
                >
                  C{idx + 1}
                </button>
              ))}
            </div>
          </>
        ) : (
          <div className="emptyState">Chưa có cảnh nào để xem trước.</div>
        )}
      </Card>
    </aside>
  );
}
