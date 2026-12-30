import { useCallback, useState } from "react";
import { useRemote } from "@/shared/lib/use-remote";
import { dateTime } from "@/shared/lib/time";
import { formatSize, read, rel, remove, type SavedProject } from "./api";
import { Icon } from "./components/icons";
import { Badge, Button, Card, SectionHeader } from "./components/ui";

/** Ảnh và clip của các dự án "Tạo video" đang nằm trên máy. `openId`: dự án đang mở, không cho xoá. */
export function ProjectList({ openId }: { openId: string }) {
  const load = useCallback((signal: AbortSignal) => read<{ projects: SavedProject[] }>("create/projects", signal), []);
  const { data, error, reload } = useRemote(load);
  const [failure, setFailure] = useState("");
  const [deleting, setDeleting] = useState("");
  const projects = data?.projects ?? [];

  const discard = async (project: SavedProject) => {
    const name = project.topic || `ngày ${dateTime(project.timestamp)}`;
    if (!confirm(`Xoá dự án ${name} (${project.files} tệp, ${formatSize(project.size)})? Ảnh và clip của dự án không lấy lại được. Video đã xuất và bài đã tạo vẫn còn.`)) return;
    setFailure("");
    setDeleting(project.id);
    try { await remove(`create/projects/${project.id}`); } catch (e) { setFailure(e instanceof Error ? e.message : "Không xoá được"); }
    setDeleting("");
    await reload();
  };

  return (
    <Card>
      <SectionHeader
        as="h3"
        title={`Dự án trên máy (${projects.length})`}
        description={`Ảnh và clip của từng dự án, tổng ${formatSize(projects.reduce((sum, p) => sum + p.size, 0))}. App không tự xoá.`}
      />
      {(error || failure) && <p role="alert" className="textError">{failure || error}</p>}
      {projects.length === 0 ? (
        <div className="emptyState">{data ? "Chưa có dự án nào." : "Đang tải…"}</div>
      ) : (
        <ul className="queueList">
          {projects.map((project) => (
            <li key={project.id} className="queueItem projectItem">
              {project.cover ? <img src={rel(project.cover)} alt="" loading="lazy" /> : <span className="projectNoCover"><Icon name="film" size={18} /></span>}
              <div className="min-w-0 flex-1">
                <div className="queueTitle">{project.topic || `Dự án ${project.id.slice(0, 8)}`}</div>
                <div className="queueMeta"><span>{dateTime(project.timestamp)}</span><span>{project.files} tệp</span><span>{formatSize(project.size)}</span></div>
              </div>
              {project.id === openId ? <Badge variant="default">Đang mở</Badge> : (
                <Button variant="ghost" size="sm" disabled={!!deleting} onClick={() => void discard(project)}>
                  <Icon name="trash" size={13} />
                  {deleting === project.id ? "Đang xoá…" : "Xoá dự án"}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
