import { Icon } from "../components/icons";
import { Alert, Badge, Button, Card, cn, LinkButton, SectionHeader } from "../components/ui";
import { rel } from "../api";
import { statusBadge } from "./status-badge";
import { CopyPromptButton } from "./copy-prompt";
import { sceneVideoBody } from "./long-workflow";
import type { CreateController } from "./use-create-video";

export function StepLong({ c }: { c: CreateController }) {
  const { busyAction, cancelBatchRef, canAiImage, canAiVideo, imageAssets, selectedScene, longImagesReady, longVideosReady, allLongImagesReady, patchDraft, updateScene, generateLongSceneImage, generateLongSceneVideo, runLongImagesSequentially, runLongVideosSequentially, runLongFullPipeline, draft } = c;
  return (
    <Card>
      <SectionHeader
        title="Bước 3 · Tạo ảnh phân cảnh → Tạo video ngắn (5–10s)"
        description="Chạy đúng quy trình 2 pha: lần lượt tạo xong hết ảnh cho mọi scene từ ảnh tham chiếu, sau đó tạo mỗi scene thành 1 video ngắn 5–10 giây."
        actions={
          <div className="ccActions">
            {(busyAction === "long-images" || busyAction === "long-videos") && (
              <Button variant="destructive" size="sm" onClick={() => { cancelBatchRef.current = true; }}>
                <Icon name="square" size={13} />
                Dừng chuỗi
              </Button>
            )}
            <Button
              variant="default"
              size="sm"
              disabled={!canAiImage || !canAiVideo || busyAction === "long-images" || busyAction === "long-videos"}
              onClick={() => void runLongFullPipeline()}
            >
              <Icon name="sparkles" size={14} />
              Chạy tự động: Hết ảnh → Hết video
            </Button>
          </div>
        }
      />

      {/* Two-phase progress trackers */}
      <div className="phaseGrid">
        <div className={cn("phaseBox", allLongImagesReady && "isReady")}>
          <div className="phaseHead">
            <strong className="ccH3">Pha 1 · Tạo ảnh phân cảnh</strong>
            <Badge variant={allLongImagesReady ? "ok" : "default"}>
              {longImagesReady}/{draft.scenes.length} ảnh
            </Badge>
          </div>
          <progress
            className="ccProgress"
            value={longImagesReady}
            max={Math.max(1, draft.scenes.length)}
            aria-label="Tiến độ Pha 1 tạo ảnh cho các phân cảnh"
          />
          <p className="ccMuted">Dùng ảnh tham chiếu + mô tả từng scene để tạo ảnh keyframe lần lượt từ Scene 1 → Scene {draft.scenes.length}.</p>
          <Button
            variant="outline"
            size="sm"
            disabled={!canAiImage || busyAction === "long-images" || busyAction === "long-videos"}
            onClick={() => void runLongImagesSequentially()}
          >
            <Icon name="image" size={14} />
            {busyAction === "long-images" ? "Đang tạo lần lượt ảnh…" : "Lần lượt tạo hết ảnh các scene"}
          </Button>
        </div>

        <div className={cn("phaseBox", longVideosReady === draft.scenes.length && draft.scenes.length > 0 && "isReady")}>
          <div className="phaseHead">
            <strong className="ccH3">Pha 2 · Tạo video ngắn (5–10s)</strong>
            <Badge variant={longVideosReady === draft.scenes.length && draft.scenes.length > 0 ? "ok" : allLongImagesReady ? "info" : "warn"}>
              {longVideosReady}/{draft.scenes.length} video
            </Badge>
          </div>
          <progress
            className="ccProgress"
            value={longVideosReady}
            max={Math.max(1, draft.scenes.length)}
            aria-label="Tiến độ Pha 2 tạo video ngắn 5 đến 10 giây cho các phân cảnh"
          />
          <p className="ccMuted">
            {allLongImagesReady
              ? "Đã đủ ảnh tất cả các scene — sẵn sàng tạo video ngắn 5–10s cho từng phân cảnh."
              : "Hoàn thành Pha 1 (tạo đủ ảnh cho mọi scene) trước khi bắt đầu tạo video hàng loạt."}
          </p>
          <Button
            variant={allLongImagesReady ? "default" : "outline"}
            size="sm"
            disabled={!canAiVideo || !allLongImagesReady || busyAction === "long-images" || busyAction === "long-videos"}
            onClick={() => void runLongVideosSequentially()}
          >
            <Icon name="video" size={14} />
            {busyAction === "long-videos" ? "Đang tạo lần lượt video…" : "Bắt đầu tạo video (5–10s) cho các scene"}
          </Button>
        </div>
      </div>

      {/* Per-scene dual media slots (Image + 5-10s Video) */}
      <div className="sceneList">
        {draft.scenes.map((scene, index) => {
          const active = selectedScene?.id === scene.id;
          const sceneRefs = imageAssets.filter((a) => (scene.refAssetIds || []).includes(a.id));
          return (
            <div
              key={scene.id}
              className={cn("sceneCard", active && "isActive")}
              onClick={() => patchDraft({ selectedSceneId: scene.id })}
            >
              <div className="sceneHead">
                <div className="sceneTitleGroup">
                  <strong className="ccH3">Scene {index + 1} · {scene.duration}s</strong>
                  {sceneRefs.length > 0 && <Badge variant="default">{sceneRefs.length} ảnh tham chiếu</Badge>}
                </div>
                <div className="ccActions">
                  {statusBadge(scene.imageStatus, "Ảnh OK", "Chưa có ảnh")}
                  {statusBadge(scene.videoStatus, `Video ${scene.duration}s OK`, "Chờ video")}
                </div>
              </div>

              <p className="ccMuted">{scene.visualPrompt || scene.narration}</p>

              <div className="dualMediaGrid" onClick={(e) => e.stopPropagation()}>
                {/* Slot 1: Keyframe Image */}
                <div className="mediaSlot">
                  <div className="phaseHead">
                    <span className="fieldLabel">1. Ảnh phân cảnh</span>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={!canAiImage || scene.imageStatus === "preparing" || scene.videoStatus === "preparing"}
                      onClick={() => void generateLongSceneImage(scene)}
                    >
                      <Icon name={scene.sceneImageUrl ? "refresh" : "image"} size={13} />
                      {scene.imageStatus === "preparing" ? "Đang tạo…" : scene.sceneImageUrl ? "Tạo lại ảnh" : "Tạo ảnh"}
                    </Button>
                  </div>
                  <div className="mediaSlotThumb">
                    {scene.sceneImageUrl
                      ? <img src={rel(scene.sceneImageUrl)} alt={`Ảnh scene ${index + 1}`} />
                      : <span>Chưa tạo ảnh phân cảnh</span>}
                  </div>
                  {scene.imageError && <Alert variant="error">{scene.imageError}</Alert>}
                </div>

                {/* Slot 2: 5-10s Short Video */}
                <div className="mediaSlot">
                  <div className="phaseHead">
                    <span className="fieldLabel">2. Video ngắn ({scene.duration}s)</span>
                    <Button
                      variant={scene.sceneImageFileName && !scene.sceneVideoUrl ? "default" : "outline"}
                      size="sm"
                      disabled={!canAiVideo || !scene.sceneImageFileName || scene.videoStatus === "preparing"}
                      onClick={() => void generateLongSceneVideo(scene)}
                    >
                      <Icon name={scene.sceneVideoUrl ? "refresh" : "video"} size={13} />
                      {scene.videoStatus === "preparing" ? "Đang tạo…" : scene.sceneVideoUrl ? "Tạo lại video" : `Tạo video ${scene.duration}s`}
                    </Button>
                  </div>
                  <div className="mediaSlotThumb">
                    {scene.sceneVideoUrl
                      ? <video key={scene.sceneVideoUrl} src={rel(scene.sceneVideoUrl)} controls muted playsInline />
                      : <span>{scene.sceneImageFileName ? "Đã có ảnh — sẵn sàng tạo video" : "Chờ ảnh phân cảnh ở Pha 1"}</span>}
                  </div>
                  {scene.videoStale && scene.sceneVideoUrl && (
                    <Alert variant="warning">
                      Video này làm từ ảnh cũ, không còn khớp ảnh mới cho đến khi bạn tạo lại.{" "}
                      <Button variant="outline" size="sm" onClick={() => updateScene(scene.id, {
                        videoStale: false, videoStatus: "ready", mediaSource: "ai-video", mediaFileName: scene.sceneVideoFileName, mediaUrl: scene.sceneVideoUrl, mediaKind: "video",
                      })}>
                        Vẫn dùng video cũ
                      </Button>
                    </Alert>
                  )}
                  {scene.videoError && <Alert variant="error">{scene.videoError}</Alert>}
                  <div className="ccActions">
                    <CopyPromptButton kind="scene" body={() => sceneVideoBody(draft, scene, scene.sceneImageFileName!)} disabled={!scene.sceneImageFileName} />
                    {scene.sceneVideoUrl && (
                      <LinkButton variant="outline" size="sm" href={rel(scene.sceneVideoUrl)} download={scene.sceneVideoFileName}>
                        <Icon name="download" size={14} />
                        Tải video
                      </LinkButton>
                    )}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="stepFooter">
        <Button variant="outline" onClick={() => patchDraft({ step: 2 })}>
          <Icon name="arrowLeft" size={15} />
          Quay lại danh sách scene
        </Button>
      </div>
    </Card>
  );
}
