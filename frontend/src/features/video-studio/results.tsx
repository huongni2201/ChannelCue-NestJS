import { useCallback, useState } from "react";
import { useRemote } from "@/shared/lib/use-remote";
import { call, formatSize, read, rel, remove, type Results } from "./api";
import { Icon } from "./components/icons";
import { Badge, Button, Card, SectionHeader, type BadgeVariant } from "./components/ui";
import { dateTime } from "@/shared/lib/time";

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

/** Mỗi thẻ là một thẻ <video> tải trước: chỉ dựng từng đợt. */
const PAGE = 30;

/** Queue status + newest rendered videos. */
export function ResultList({ folder, onEditExported, onDeleted }: { folder: string; onEditExported?: (fileName: string) => void; onDeleted?: (fileName: string) => void }) {
  const [shown, setShown] = useState(PAGE);
  const [deleteError, setDeleteError] = useState("");
  const load = useCallback((signal: AbortSignal) => read<Results>("results", signal), []);
  const { data, error, reload: retry } = useRemote(load, 5000);
  const items = data?.items ?? [];
  const queueJobs = data?.recentJobs ?? [];
  const [stopError, setStopError] = useState("");
  const stop = async (id: string) => {
    setStopError("");
    try { await call(`jobs/${id}/stop`, {}); } catch (e) { setStopError(e instanceof Error ? e.message : "Không dừng được"); }
    await retry();
  };
  const discard = async (fileName: string, size: number, timestamp: number) => {
    if (!confirm(`Xoá video lúc ${dateTime(timestamp)} (${formatSize(size)})? Không lấy lại được. Bài đã tạo từ video này vẫn còn.`)) return;
    setDeleteError("");
    try { await remove(`files/${fileName}`); onDeleted?.(fileName); } catch (e) { setDeleteError(e instanceof Error ? e.message : "Không xoá được"); }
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
        {deleteError && <p role="alert" className="textError">{deleteError}</p>}
        {items.length ? (
          <div className="resultGrid">
            {items.slice(0, shown).map((item) => {
              const fileName = item.file.split("/").pop() || "";
              return (
                <div key={item.file} className="resultCard">
                  <div className="relative">
                    <video src={rel(item.file)} controls preload="metadata" playsInline />
                    {/* Cùng kiểu nút tải ở trang Chờ duyệt: chỉ icon, hover mới hiện nền mờ. */}
                    <a className="absolute right-1.5 top-1.5 grid size-9 place-items-center rounded-lg text-white/80 transition-colors duration-150 hover:bg-black/45 hover:text-white focus-visible:bg-black/45 focus-visible:text-white focus-visible:outline-2 focus-visible:outline-white [&_svg]:drop-shadow-[0_0_2px_rgb(0_0_0/0.9)]" href={rel(item.file)} download={fileName} aria-label={`Tải MP4 ${fileName}`} title="Tải MP4">
                      <Icon name="download" size={16} />
                    </a>
                  </div>
                  <div className="resultMeta">
                    <span className="resultDate">{dateTime(item.timestamp)} · {formatSize(item.size)}</span>
                    <div className="ccActions">
                      {onEditExported && fileName && (
                        <Button variant="ghost" size="sm" onClick={() => onEditExported(fileName)}>
                          <Icon name="scissors" size={13} />
                          Chỉnh sửa
                        </Button>
                      )}
                      <Button variant="ghost" size="sm" onClick={() => void discard(fileName, item.size, item.timestamp)}>
                        <Icon name="trash" size={13} />
                        Xoá
                      </Button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="emptyState">Chưa có video nào được xuất.</div>
        )}
        {items.length > shown && <Button variant="outline" size="sm" onClick={() => setShown((n) => n + PAGE)}>Xem thêm {Math.min(PAGE, items.length - shown)} video</Button>}
      </Card>
    </div>
  );
}
