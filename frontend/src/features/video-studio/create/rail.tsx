import { Icon } from "../components/icons";
import { Badge, Button, Card, cn } from "../components/ui";
import { PIPE_STEPS, pipeDone } from "../storyboard";
import type { CreateController } from "./use-create-video";
import type { IconName } from "../components/icons";
import type { CreateVideoType } from "../api";

const FLOW_TYPES: { id: CreateVideoType; title: string; badge: string; desc: string; icon: IconName }[] = [
  {
    id: "product",
    title: "Video tạo sản phẩm",
    badge: "Storyboard 3×3 / 4×4 / 5×5",
    desc: "Bắt buộc có ảnh mẫu → AI lên content, tạo storyboard 3×3 (9 cảnh cho 10/15s) 4×4 (16 cảnh cho 30s) hoặc 5×5 (25 cảnh cho 60s).",
    icon: "grid",
  },
  {
    id: "long",
    title: "Video dài",
    badge: "5–10s / scene",
    desc: "AI tạo các scene → lần lượt tạo ảnh từng scene từ ảnh tham chiếu → tạo video 5–10s/scene → ghép thành video dài.",
    icon: "clapperboard",
  },
];

export function Rail({ c }: { c: CreateController }) {
  const { pipeRun, pipeErr, isExporting, isProduct, gridLabel, steps, patchDraft, switchFlowType, runPipeline, stopPipeline, pipeBusy, pipeDoneCount, draft, finished, onNewProject } = c;
  return (
    <aside className="createRail" aria-label="Tiến độ dự án">
      <Card className="railCard">
        <fieldset className="ccFieldset">
          <legend className="fieldLabel">Loại video</legend>
          <div className="flowSelectorGrid" role="radiogroup" aria-label="Loại video muốn tạo">
            {FLOW_TYPES.map((flow) => (
              <button
                key={flow.id}
                type="button"
                role="radio"
                aria-checked={draft.createType === flow.id}
                className="flowCard"
                title={`${flow.badge}. ${flow.desc}`}
                onClick={() => switchFlowType(flow.id)}
              >
                <Icon name={flow.icon} size={14} />
                {flow.title.replace("Video tạo ", "")}
              </button>
            ))}
          </div>
        </fieldset>

        <nav aria-label="Các bước tạo video">
          <ol className="stepList">
            {steps.map((st) => {
              const active = draft.step === st.id;
              const done = draft.step > st.id;
              return (
                <li key={st.id}>
                  <button
                    type="button"
                    className={cn("stepBtn", done && "isDone")}
                    aria-current={active ? "step" : undefined}
                    onClick={() => patchDraft({ step: st.id })}
                  >
                    <span className="stepNum" aria-hidden="true">
                      {done ? <Icon name="check" size={13} /> : st.id}
                    </span>
                    <span className="stepText">
                      <span>{st.label}</span>
                      {st.caps.map((c, i) => (
                        <small key={i} className="stepCap">
                          <span className={cn("capDot", c.off && "isOff")} aria-hidden="true" />
                          {c.text}
                        </small>
                      ))}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>

        {onNewProject && (
          <Button
            variant="outline"
            size="sm"
            disabled={pipeBusy || isExporting}
            onClick={() => { if (window.confirm("Bắt đầu dự án mới? Bản nháp đang soạn sẽ bị bỏ. Video đã xuất vẫn còn trong Thư viện video.")) onNewProject(); }}
          >
            Dự án mới
          </Button>
        )}
      </Card>

      {isProduct && (
        <Card className="railCard">
          <div className="phaseHead">
            <span className="fieldLabel">Chạy tự động</span>
            {pipeRun && (
              <Button variant="destructive" size="sm" onClick={stopPipeline}>
                <Icon name="square" size={13} />
                Dừng sau bước này
              </Button>
            )}
          </div>
          <div className="railBar" role="progressbar" aria-label="Tiến độ chạy tự động" aria-valuemin={0} aria-valuemax={PIPE_STEPS.length} aria-valuenow={pipeDoneCount}>
            <i style={{ width: `${(pipeDoneCount / PIPE_STEPS.length) * 100}%` }} />
          </div>
          <ol className="pipeList">
            {PIPE_STEPS.map((st, i) => {
              const err = pipeErr[st.id] || (st.id === "export" && !isExporting && !draft.exportedFile && finished && finished.status !== "completed" ? finished.error || "Xuất video đã dừng" : "");
              const running = pipeRun === st.id || (st.id === "export" && isExporting);
              const done = !err && !running && pipeDone(st.id, draft);
              return (
                <li key={st.id} className="pipeItem">
                  <span className="pipeName">{i + 1}. {st.id === "sheets" ? `Ảnh storyboard ${gridLabel}` : st.label}</span>
                  <Badge variant={err ? "error" : running ? "warn" : done ? "ok" : "default"}>
                    {err ? "Lỗi" : running ? "Đang chạy…" : done ? "Xong" : "Chờ"}
                  </Badge>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={pipeBusy || isExporting}
                    title="Chạy lại bước này rồi chạy tiếp các bước sau"
                    onClick={() => void runPipeline(st.id, true)}
                  >
                    Chạy lại
                  </Button>
                  {err && <small className="pipeErr">{err}</small>}
                </li>
              );
            })}
          </ol>
          <Button variant="default" disabled={pipeBusy || isExporting} onClick={() => void runPipeline("content", false)}>
            <Icon name="play" size={14} />
            {pipeRun ? "Đang chạy…" : "Chạy từ đầu đến cuối"}
          </Button>
        </Card>
      )}
    </aside>
  );
}
