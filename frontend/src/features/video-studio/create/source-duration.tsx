import { cn } from "../components/ui";
import { PRODUCT_DURATIONS, LONG_DURATION_PRESETS, LONG_SCENE_DURATIONS } from "../storyboard";
import type { CreateController } from "./use-create-video";

// Duration picker: fixed product durations, or total + per-scene duration for the long flow.
export function SourceDuration({ c }: { c: CreateController }) {
  const { isProduct, patchDraft, changeProductDuration, draft } = c;
  return isProduct ? (
      <fieldset className="ccFieldset">
        <legend className="fieldLabel">Chọn thời lượng video sản phẩm</legend>
        <div className="durationGrid" role="radiogroup" aria-label="Thời lượng video sản phẩm">
          {PRODUCT_DURATIONS.map((opt) => (
            <button
              key={opt.sec}
              type="button"
              role="radio"
              aria-checked={draft.productDuration === opt.sec}
              className="durationCard"
              onClick={() => changeProductDuration(opt.sec)}
            >
              <span className="durationVal">{opt.sec} giây</span>
              <span className="durationHint">{opt.hint}</span>
            </button>
          ))}
        </div>
      </fieldset>
    ) : (
      <div className="fieldGrid2">
        <fieldset className="ccFieldset">
          <legend className="fieldLabel">Tổng thời lượng video dài (giây)</legend>
          <div className="chipList">
            {LONG_DURATION_PRESETS.map((sec) => (
              <button
                key={sec}
                type="button"
                aria-pressed={draft.longTargetDuration === sec}
                className={cn("ccChip", draft.longTargetDuration === sec && "isActive")}
                onClick={() => patchDraft({ longTargetDuration: sec, targetDuration: sec })}
              >
                {sec >= 60 ? `${sec / 60} phút (${sec}s)` : `${sec}s`}
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset className="ccFieldset">
          <legend className="fieldLabel">Thời lượng mỗi scene (5–10 giây)</legend>
          <div className="chipList">
            {LONG_SCENE_DURATIONS.map((sec) => (
              <button
                key={sec}
                type="button"
                aria-pressed={draft.longSceneDuration === sec}
                className={cn("ccChip", draft.longSceneDuration === sec && "isActive")}
                onClick={() => patchDraft({ longSceneDuration: sec })}
              >
                {sec}s / scene
              </button>
            ))}
          </div>
          <span className="ccMuted">
            Ước tính: khoảng <b>{Math.max(3, Math.round(draft.longTargetDuration / draft.longSceneDuration))} scene</b> (mỗi scene tạo 1 ảnh → 1 video {draft.longSceneDuration}s).
          </span>
        </fieldset>
      </div>
    );
}
