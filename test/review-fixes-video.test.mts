import assert from "node:assert/strict";
import { test } from "node:test";
import { pipeDone, scriptKey } from "../frontend/src/features/video-studio/storyboard.ts";

test("đổi kịch bản thì cảnh, ảnh, video cũ không còn được coi là xong", () => {
  const draft: any = { scriptHook: "A", scriptBody: "", scriptCta: "", existingScript: "", sourceMode: "idea", productDuration: 15,
    scenes: [{ id: "s" }], storyboardSheets: [0, 1].map((sheetIndex) => ({ sheetIndex, status: "ready", videoStatus: "ready" })) };
  const done = () => (["scenes", "sheets", "videos"] as const).map((id) => pipeDone(id, draft));
  assert.deepEqual(done(), [true, true, true], "bản nháp cũ chưa ghi scenesScript vẫn giữ nguyên");
  draft.scenesScript = scriptKey(draft);
  assert.deepEqual(done(), [true, true, true]);
  draft.scriptHook = "B";
  assert.deepEqual(done(), [false, false, false]);
});
