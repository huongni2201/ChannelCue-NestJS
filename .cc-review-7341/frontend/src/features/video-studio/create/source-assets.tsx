import { Icon } from "../components/icons";
import { Badge, Button, cn } from "../components/ui";
import { rel } from "../api";
import type { CreateController } from "./use-create-video";

// Upload panel: product sample image (required) or long-video reference images, plus the asset tray.
export function SourceAssets({ c }: { c: CreateController }) {
  const { busyAction, productInputRef, isProduct, imageAssets, gridLabel, removeAsset, draft } = c;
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
  );
}
