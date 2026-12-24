import assert from "node:assert/strict";
import { test } from "node:test";
import { pipeDone, scriptKey } from "../frontend/src/features/video-studio/storyboard.ts";

test("đổi kịch bản thì cảnh, ảnh, video và file xuất cũ không còn được coi là xong", () => {
  const draft: any = { scriptHook: "A", scriptBody: "", scriptCta: "", existingScript: "", sourceMode: "idea", productDuration: 15,
    scenes: [{ id: "s" }], storyboardSheets: [{ sheetIndex: 0, status: "ready", videoStatus: "ready" }], exportedFile: "A.mp4" };
  const done = () => (["scenes", "sheets", "videos", "export"] as const).map((id) => pipeDone(id, draft));
  assert.deepEqual(done(), [true, true, true, true], "bản nháp cũ chưa ghi scenesScript vẫn giữ nguyên");
  draft.scenesScript = scriptKey(draft);
  assert.deepEqual(done(), [true, true, true, true]);
  draft.scriptHook = "B";
  assert.deepEqual(done(), [false, false, false, false]);
});
