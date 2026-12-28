import { useCallback, useState } from "react";
import { useRemote } from "@/shared/lib/use-remote";
import { call, read, rel, type Results } from "./api";
import { Icon } from "./components/icons";
import { Badge, Button, Card, LinkButton, SectionHeader, type BadgeVariant } from "./components/ui";

const STATUS_LABELS: Record<string, string> = {
  pending: "Đang chờ",
  "running": "Đang dựng",
  completed: "Hoàn tất",
  error: "Lỗi",
  "stopped": "Đã dừng",
};

const STATUS_VARIANT: Record<string, BadgeVariant> = {
  pending: "warn",
  "running": "warn",
  completed: "ok",
  error: "error",
  "stopped": "error",
};

/** Queue status + newest rendered videos. `reload` changes whenever a build starts or finishes. */
export function ResultList({ folder, reload, onEditExported }: { folder: string; reload: number; onEditExported?: (fileName: string) => void }) {
  const load = useCallback((signal: AbortSignal) => read<Results>("results", signal), [reload]);
  const { data, error, reload: retry } = useRemote(load, 5000);
  const items = data?.items ?? [];
  const queueJobs = data?.recentJobs ?? [];
  const [stopError, setStopError] = useState("");
  const stop = async (id: string) => {
    setStopError("");
    try { await call(`jobs/${id}/stop`, {}); } catch (e) { setStopError(e instanceof Error ? e.message : "Không dừng được"); }
    await retry();
  };

  return (
    <div className="pageStack">
      {error && <p role="alert">{error} <button onClick={retry}>Thử lại</button></p>}
      <Card>
        <SectionHeader
          as="h3"
          title="Hàng đợi & nhật ký dựng gần đây"
          actions={<Badge variant="default">{queueJobs.length} tiến trình trong phiên</Badge>}
        />
        {stopError && <p role="alert" className="textError">{stopError}</p>}
        {queueJobs.length === 0 ? (
          <div className="emptyState">Chưa có tiến trình render nào trong hàng đợi.</div>
        ) : (
          <ul className="queueList">
            {queueJobs.map((job) => (
              <li key={job.id} className="queueItem">
                <div className="queueHead">
                  <span className="queueTitle">{job.description || `Job ${job.id.slice(0, 8)}`}</span>
                  <Badge variant={STATUS_VARIANT[job.status] || "default"}>
                    {STATUS_LABELS[job.status] || job.status}
                  </Badge>
                  {(job.status === "pending" || job.status === "running") && (
                    <Button variant="outline" size="sm" onClick={() => stop(job.id)}>Dừng</Button>
                  )}
                </div>
                <div className="queueMeta">
                  <span className="monoId">{job.id.slice(0, 8)}</span>
                  {job.mode && <span>Chế độ: {job.mode}</span>}
                  {job.error ? <span className="textError">{job.error}</span> : job.last ? <span>{job.last}</span> : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <SectionHeader
          as="h3"
          title={`Video đã xuất (${items.length})`}
          description={folder ? `Thư mục lưu: ${folder}` : undefined}
        />
        {items.length ? (
          <div className="resultGrid">
            {items.map((item) => {
              const fileName = item.file.split("/").pop() || "";
              return (
                <div key={item.file} className="resultCard">
                  <video src={rel(item.file)} controls preload="metadata" playsInline />
                  <div className="resultMeta">
                    <span className="resultDate">{new Date(item.timestamp).toLocaleString("vi-VN")}</span>
                    <div className="ccActions">
                      <LinkButton variant="outline" size="sm" href={rel(item.file)} download={fileName}>
                        <Icon name="download" size={13} />
                        Tải MP4
                      </LinkButton>
                      {onEditExported && fileName && (
                        <Button variant="ghost" size="sm" onClick={() => onEditExported(fileName)}>
                          <Icon name="scissors" size={13} />
                          Chỉnh sửa
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="emptyState">Chưa có video nào được xuất.</div>
        )}
      </Card>
    </div>
  );
}
