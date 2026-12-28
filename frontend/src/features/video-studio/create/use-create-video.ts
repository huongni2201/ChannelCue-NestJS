import type { CreateVideoProps } from "./use-create-state";
import { useCreateState } from "./use-create-state";
import { useDraftEdits } from "./use-draft-edits";
import { useExport } from "./use-export";
import { useLongPipeline } from "./use-long-pipeline";
import { usePipeline } from "./use-pipeline";
import { useEditWatch } from "./use-edit-watch";
import { useProductGeneration } from "./use-product-generation";
import { useUploads } from "./use-uploads";

export type { CreateVideoProps };

/** Everything the "Tạo video" components need: the page state plus every action, merged into one object. */
export function useCreateVideo(props: CreateVideoProps) {
  const state = useCreateState(props);
  const watch = useEditWatch(state);
  const edits = useDraftEdits(state);
  const uploads = useUploads(state);
  const product = useProductGeneration({ ...state, ...uploads });
  const long = useLongPipeline(state);
  const exporting = useExport(state);
  const pipeline = usePipeline({ ...state, ...product, ...exporting });
  return { ...state, ...watch, ...edits, ...uploads, ...product, ...long, ...exporting, ...pipeline };
}

export type CreateController = ReturnType<typeof useCreateVideo>;
