import { Alert } from "./components/ui";
import { PreviewSide } from "./create/preview-side";
import { Rail } from "./create/rail";
import { StepExport } from "./create/step-export";
import { StepLong } from "./create/step-long";
import { StepScenes } from "./create/step-scenes";
import { StepSheets } from "./create/step-sheets";
import { StepSource } from "./create/step-source";
import { useCreateVideo, type CreateVideoProps } from "./create/use-create-video";

/** Page "Tạo video": the state and actions live in create/use-create-video.ts, each area of the page in its own component in create/. */
export function CreateVideo(props: CreateVideoProps) {
  const c = useCreateVideo(props);
  const { draft, notice, isProduct, isLong, productInputRef, sheetUploadRef, handleUploadFiles, handleUploadSheet } = c;
  return (
    <div className="createBench">
      {/* Shared hidden file inputs */}
      <input ref={productInputRef} type="file" multiple accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm" hidden onChange={(e) => void handleUploadFiles(e, false)} />
      <input ref={sheetUploadRef} type="file" accept="image/png,image/webp,image/jpeg" hidden onChange={(e) => void handleUploadSheet(e)} />

      <Rail c={c} />

      <div className="createMain pageStack">
        {notice.text && <Alert variant={notice.error ? "error" : "info"}>{notice.text}</Alert>}

        {draft.step === 1 && <StepSource c={c} />}

        {draft.step >= 2 && (
          <div className="studioSplit">
            <div className="splitMain">
              {draft.step === 2 && <StepScenes c={c} />}
              {draft.step === 3 && isProduct && <StepSheets c={c} />}
              {draft.step === 3 && isLong && <StepLong c={c} />}
              {draft.step === 4 && <StepExport c={c} />}
            </div>
            <PreviewSide c={c} />
          </div>
        )}
      </div>
    </div>
  );
}
