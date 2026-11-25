import { PIPE_STEPS, pipeDone, type PipeId } from "../storyboard";
import type { useCreateState } from "./use-create-state";
import type { useProductGeneration } from "./use-product-generation";
import type { useExport } from "./use-export";

// The "chạy tự động" pipeline of the product flow (script → scenes → sheets → videos → export).
export function usePipeline(s: ReturnType<typeof useCreateState> & ReturnType<typeof useProductGeneration> & ReturnType<typeof useExport>) {
  const { draftRef, setPipeRun, pipeErr, setPipeErr, setNotice, cancelBatchRef, patchDraft, generateScript, generateStoryboard, runSheets, startExport } = s;

  const pipeRunners: Record<PipeId, (redo: boolean) => Promise<string>> = {
    content: (redo) => (redo || !pipeDone("content", draftRef.current) ? generateScript() : Promise.resolve("")),
    scenes: () => generateStoryboard(),
    sheets: (redo) => runSheets("image", redo),
    videos: (redo) => runSheets("video", redo),
    export: () => startExport(),
  };

  /** Chạy từ bước `from` đến hết. Bước đã xong thì bỏ qua; bước vừa lỗi hoặc `force` thì chạy lại và làm lại cả các bước sau nó. */
  async function runPipeline(from: PipeId, force: boolean) {
    const redo = new Set<PipeId>(Object.keys(pipeErr) as PipeId[]);
    setPipeErr({});
    cancelBatchRef.current = false;
    let ran = 0;
    for (let i = PIPE_STEPS.findIndex((s) => s.id === from); i < PIPE_STEPS.length; i++) {
      if (cancelBatchRef.current) return;
      const { id, page } = PIPE_STEPS[i];
      const again = redo.has(id) || (force && id === from);
      if (!again && pipeDone(id, draftRef.current)) continue;
      setPipeRun(id);
      patchDraft({ step: page });
      ran++;
      const err = await pipeRunners[id](again);
      setPipeRun("");
      if (err) return setPipeErr({ [id]: err });
      if (again) PIPE_STEPS.slice(i + 1).forEach((s) => redo.add(s.id));
    }
    if (!ran) setNotice({ text: "Mọi bước đã xong. Bấm “Chạy lại” ở bước muốn làm lại." });
  }
  const stopPipeline = () => { cancelBatchRef.current = true; };

  return { pipeRunners, runPipeline, stopPipeline };
}
