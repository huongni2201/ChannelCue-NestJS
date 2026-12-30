import { Icon } from "../components/icons";
import { Badge, Button, cn } from "../components/ui";
import { rel, type ImageUse } from "../api";
import type { CreateController } from "./use-create-video";

const IMAGE_USES: { id: ImageUse; title: string; hint: string }[] = [
  { id: "item", title: "Cùng một món", hint: "Giày, túi, quần áo… Giữ y hệt trong mọi cảnh" },
  { id: "scenes", title: "Nhiều cảnh khác nhau", hint: "Du lịch, quán ăn, sự kiện… Mỗi cảnh dùng một ảnh" },
];

// Upload panel: short-video photos (required) and how to use them, or long-video reference images, plus the asset tray.
export function SourceAssets({ c }: { c: CreateController }) {
  const { busyAction, productInputRef, isProduct, imageAssets, removeAsset, patchDraft, pipeBusy, draft } = c;
  return (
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
            {isProduct ? "Ảnh của bạn (1 hoặc nhiều)" : "Ảnh tham chiếu nhân vật / bối cảnh / sản phẩm"}
            {" "}
            {isProduct ? (
              <Badge variant={imageAssets.length > 0 ? "ok" : "warn"}>
                {imageAssets.length > 0 ? `Đã có ${imageAssets.length} ảnh` : "Bắt buộc"}
              </Badge>
            ) : (
              <Badge variant={imageAssets.length > 0 ? "ok" : "default"}>
                {imageAssets.length > 0 ? `${imageAssets.length} ảnh tham chiếu` : "Khuyên dùng"}
              </Badge>
            )}
          </strong>
          <p className="ccMuted">
            {isProduct
              ? "AI xem ảnh để lên content và tạo ảnh từng cảnh. Chọn được nhiều ảnh cùng lúc."
              : "Các ảnh tham chiếu sẽ được ghép cùng mô tả mỗi scene để tạo ảnh phân cảnh đồng nhất."}
          </p>
        </div>
        <div className="ccActions">
          <Button variant={isProduct && imageAssets.length === 0 ? "default" : "outline"} size="sm" disabled={busyAction === "upload"} onClick={() => productInputRef.current?.click()}>
            <Icon name="upload" size={14} />
            {isProduct ? imageAssets.length ? "Thêm ảnh" : "Tải ảnh lên" : "Thêm ảnh tham chiếu"}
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
                <span className="assetTypeTag">{asset.kind === "logo" ? "Logo" : asset.kind === "video" ? "Clip" : isProduct ? "Ảnh" : "Tham chiếu"}</span>
                <span className="assetName" title={asset.name}>{asset.name}</span>
              </div>
            </div>
          ))}
        </div>
      )}
      {isProduct && (
        <fieldset className="ccFieldset">
          <legend className="fieldLabel">Ảnh dùng thế nào?</legend>
          <div className="modeGrid" role="radiogroup" aria-label="Ảnh dùng thế nào">
            {IMAGE_USES.map((u) => (
              <button key={u.id} type="button" role="radio" aria-checked={draft.imageUse === u.id} disabled={pipeBusy} className="modeCard" onClick={() => patchDraft({ imageUse: u.id })}>
                <span className="modeCardTitle">{u.title}</span>
                <span className="modeCardHint">{u.hint}</span>
              </button>
            ))}
          </div>
        </fieldset>
      )}
    </div>
  );
}
