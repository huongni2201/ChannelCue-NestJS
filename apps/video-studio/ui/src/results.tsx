import { useEffect, useState } from "react";
import { call, rel, type QueueJob, type Results } from "./api";
import { Icon } from "./components/icons";
import { Badge, Button, Card, LinkButton, SectionHeader, type BadgeVariant } from "./components/ui";

const STATUS_LABELS: Record<string, string> = {
  cho: "Đang chờ",
  "dang-chay": "Đang dựng",
  xong: "Hoàn tất",
  loi: "Lỗi",
  "da-dung": "Đã dừng",
};

const STATUS_VARIANT: Record<string, BadgeVariant> = {
  cho: "warn",
  "dang-chay": "warn",
  xong: "ok",
  loi: "error",
  "da-dung": "error",
};

/** Queue status + newest rendered videos. `reload` changes whenever a build starts or finishes. */
export function ResultList({ folder, reload, onEditExported }: { folder: string; reload: number; onEditExported?: (fileName: string) => void }) {
  const [items, setItems] = useState<Results["ds"]>([]);
  const [queueJobs, setQueueJobs] = useState<QueueJob[]>([]);

  useEffect(() => {
    let active = true;
    const load = () => {
      call<Results>("results")
        .then((r) => {
          if (!active) return;
          setItems(r.ds || []);
          setQueueJobs(r.viec || []);
        })
        .catch(() => {
          if (!active) return;
          setItems([]);
          setQueueJobs([]);
        });
    };
    load();
    const timer = setInterval(load, 5000);
    return () => { active = false; clearInterval(timer); };
  }, [reload]);

  return (
    <div className="pageStack">
      <Card>
        <SectionHeader
          as="h3"
          title="Hàng đợi & nhật ký dựng gần đây"
          actions={<Badge variant="default">{queueJobs.length} tiến trình trong phiên</Badge>}
        />
        {queueJobs.length === 0 ? (
          <div className="emptyState">Chưa có tiến trình render nào trong hàng đợi.</div>
        ) : (
          <ul className="queueList">
            {queueJobs.map((job) => (
              <li key={job.id} className="queueItem">
                <div className="queueHead">
                  <span className="queueTitle">{job.moTa || `Job ${job.id.slice(0, 8)}`}</span>
                  <Badge variant={STATUS_VARIANT[job.trangThai] || "default"}>
                    {STATUS_LABELS[job.trangThai] || job.trangThai}
                  </Badge>
                </div>
                <div className="queueMeta">
                  <span className="monoId">{job.id.slice(0, 8)}</span>
                  {job.cheDo && <span>Chế độ: {job.cheDo}</span>}
                  {job.loi ? <span className="textError">{job.loi}</span> : job.cuoi ? <span>{job.cuoi}</span> : null}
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
              const fileName = item.tep.split("/").pop() || "";
              return (
                <div key={item.tep} className="resultCard">
                  <video src={rel(item.tep)} controls preload="metadata" playsInline />
                  <div className="resultMeta">
                    <span className="resultDate">{new Date(item.luc).toLocaleString("vi-VN")}</span>
                    <div className="ccActions">
                      <LinkButton variant="outline" size="sm" href={rel(item.tep)} download={fileName}>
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
