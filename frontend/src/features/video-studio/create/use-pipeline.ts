import { pipeDone, type PipeId } from "../storyboard";
import type { useCreateState } from "./use-create-state";
import type { useProductGeneration } from "./use-product-generation";

// The "chạy tự động" pipeline of the product flow (script → scenes → sheets → videos → Antigravity).
export function usePipeline(s: ReturnType<typeof useCreateState> & ReturnType<typeof useProductGeneration>) {
  const { draftRef, setPipeRun, pipeErr, setPipeErr, setNotice, cancelBatchRef, patchDraft, generateScript, generateStoryboard, runSheets, startFinalEdit, pipeSteps } = s;

  const pipeRunners: Record<PipeId, (redo: boolean) => Promise<string>> = {
    content: (redo) => (redo || !pipeDone("content", draftRef.current) ? generateScript() : Promise.resolve("")),
    scenes: () => generateStoryboard(),
    sheets: (redo) => runSheets("image", redo),
    videos: (redo) => runSheets("video", redo),
    // Chỉ xếp việc rồi thôi: dựng mất 10–30 phút, trang tự theo dõi.
    edit: (redo) => startFinalEdit(redo),
  };

  /** Chạy từ bước `from` đến hết. Bước đã xong thì bỏ qua; bước vừa lỗi hoặc `force` thì chạy lại và làm lại cả các bước sau nó. */
  async function runPipeline(from: PipeId, force: boolean) {
    const redo = new Set<PipeId>(Object.keys(pipeErr) as PipeId[]);
    setPipeErr({});
    cancelBatchRef.current = false;
    let ran = 0;
    for (let i = pipeSteps.findIndex((s) => s.id === from); i < pipeSteps.length; i++) {
      if (cancelBatchRef.current) return;
      const { id, page } = pipeSteps[i];
      const again = redo.has(id) || (force && id === from);
      if (!again && pipeDone(id, draftRef.current)) continue;
      setPipeRun(id);
      patchDraft({ step: page });
      ran++;
      const err = await pipeRunners[id](again);
      setPipeRun("");
      if (err) return setPipeErr({ [id]: err });
      if (again) pipeSteps.slice(i + 1).forEach((s) => redo.add(s.id));
    }
    if (!ran) setNotice({ text: "Mọi bước đã xong. Bấm “Chạy lại” ở bước muốn làm lại." });
  }
  const stopPipeline = () => { cancelBatchRef.current = true; };

  return { pipeRunners, runPipeline, stopPipeline };
}
