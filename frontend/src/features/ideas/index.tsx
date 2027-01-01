import { useCallback, useState } from "react";
import { useApp } from "@/dashboard/app-context";
import { api, get } from "@/dashboard/api";
import { useFields } from "@/dashboard/field-context";
import { UnassignedPages } from "@/dashboard/unassigned-pages";
import { pagesOfField } from "@/shared/lib/field";
import { openReview } from "@/features/content-review/api";
import { CompetitorsSection } from "@/features/lab/competitors";
import { useDestinations } from "@/features/planner/composer/use-destinations";
import { ContentPicker } from "@/features/planner/content-picker";
import { useRemote } from "@/shared/lib/use-remote";
import { ActionButton } from "@/shared/ui/action-button";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { Segmented } from "@/shared/ui/choice";
import { Card } from "@/shared/ui/card";
import { Field, Select, Switch } from "@/shared/ui/input";
import { Table, Td, Th } from "@/shared/ui/table";
import { toast } from "@/shared/ui/toast";
import { contentLabel, contentOf, type PostContent } from "@shared/post-content";
import { fullDate } from "@/shared/lib/time";

type Status = "new" | "picked" | "used" | "dropped";
type Category = "huu-ich" | "cau-chuyen" | "tuong-tac" | "ban-hang";
interface Idea extends Partial<PostContent> { id: string; title: string; angle: string; why: string; category: Category; status: Status; reviewSessionId?: string; sources: { kind: "competitor" | "question" | "trend"; ref: string; text: string }[] }
interface Result { category: Category; posts: number; comments: number; phones: number }
interface Settings { enabled: boolean; lastError?: string }
interface Plan { enabled: boolean; images: 0 | 1 | 4; target: { accountId: string; targetId: string; targetName: string } | null; lastError?: string; coveredUntil: string | null }

const TABS: [Status, string][] = [["new", "Mới"], ["picked", "Đã chọn"], ["used", "Đã dùng"], ["dropped", "Đã bỏ"]];
const CATEGORY: Record<Category, string> = { "huu-ich": "Hữu ích", "cau-chuyen": "Câu chuyện", "tuong-tac": "Tương tác", "ban-hang": "Bán hàng" };
const SOURCE = { competitor: "bài đối thủ", question: "câu hỏi của khách", trend: "xu hướng (chưa kiểm chứng)" };

const readIdeas = (signal: AbortSignal) => get<Idea[]>("/api/ideas", signal);
const readSettings = (signal: AbortSignal) => get<Settings>("/api/ideas/settings", signal);
const readPlan = (signal: AbortSignal) => get<Plan>("/api/page-plan", signal);
const readResults = (signal: AbortSignal) => get<Result[]>("/api/ideas/results", signal);

export function IdeasTab() {
  const [showCompetitors, setShowCompetitors] = useState(false);
  const [tab, setTab] = useState<Status>("new");
  const ideas = useRemote(readIdeas);
  const settings = useRemote(readSettings);
  const results = useRemote(readResults);
  const act = useCallback(async (fn: () => Promise<unknown>) => {
    try { await fn(); } catch (e) { toast((e as Error).message); }
  }, []);

  const generate = async () => {
    const out = await api<{ added: number; rejected: number }>("POST", "/api/ideas/generate");
    toast(`Thêm ${out.added} ý tưởng${out.rejected ? `, loại ${out.rejected} ý thiếu nguồn` : ""}`);
    await ideas.reload();
  };
  const setStatus = (id: string, status: Status) => act(async () => { await api("PATCH", `/api/ideas/${id}`, { status }); await ideas.reload(); });
  const setContent = (id: string, content: PostContent) => act(async () => { await api("PATCH", `/api/ideas/${id}`, content); await ideas.reload(); });
  const list = ideas.data ?? [];
  const shown = list.filter((i) => i.status === tab).reverse();

  return (
    <div className="grid gap-3.5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Switch checked={!!settings.data?.enabled} disabled={!settings.data} onChange={(enabled) => act(async () => { await api("PATCH", "/api/ideas/settings", { enabled }); await settings.reload(); })}>Tự tạo ý tưởng mỗi tuần</Switch>
        <ActionButton variant="default" size="sm" onAction={generate}>Tạo ý tưởng tuần này</ActionButton>
      </div>
      {settings.data?.lastError && <Alert variant="error">Lượt tự tạo gần nhất lỗi: {settings.data.lastError}</Alert>}
      <PagePlanCard onFilled={() => void ideas.reload()} />
      <div>
        <Button size="sm" aria-expanded={showCompetitors} onClick={() => setShowCompetitors(!showCompetitors)}>
          {showCompetitors ? "Ẩn Page đối thủ" : "Thêm Page đối thủ"}
        </Button>
      </div>
      {showCompetitors && <CompetitorsSection />}
      <Segmented className="justify-self-start" label="Lọc theo trạng thái" value={tab} onChange={setTab} options={TABS.map(([key, label]) => [key, `${label} ${list.filter((i) => i.status === key).length}`] as const)} />
      {ideas.error && <Alert variant="error">{ideas.error} <Button size="sm" onClick={ideas.reload}>Thử lại</Button></Alert>}
      {ideas.data && !shown.length && (
        <Card className="text-center text-muted-foreground">
          Chưa có ý tưởng ở mục này. Thêm Page đối thủ để có nguồn tốt hơn.
        </Card>
      )}
      {shown.map((idea) => (
        <Card key={idea.id} className="grid gap-1.5">
          <h3 className="m-0 break-words text-sm font-semibold">{CATEGORY[idea.category]} · {idea.title}</h3>
          {idea.angle && <p className="m-0 break-words text-sm">{idea.angle}</p>}
          {idea.why && <p className="m-0 break-words text-sm text-muted-foreground">Vì sao: {idea.why}</p>}
          <ul className="m-0 grid list-none gap-0.5 p-0 text-xs text-muted-foreground">
            {idea.sources.map((s, i) => (
              <li key={i} className="break-words">Nguồn: {SOURCE[s.kind]} — {s.text.slice(0, 120)}{/^https:\/\//.test(s.ref) && <> <a href={s.ref} target="_blank" rel="noreferrer" className="text-primary">mở</a></>}</li>
            ))}
          </ul>
          {!idea.reviewSessionId && (idea.status === "new" || idea.status === "picked")
            ? <ContentPicker value={contentOf(idea)} onChange={(content) => void setContent(idea.id, content)} />
            : <p className="m-0 text-xs text-muted-foreground">{contentLabel(contentOf(idea))}</p>}
          {(idea.status !== "used" || idea.reviewSessionId) && (
            <div className="flex flex-wrap justify-end gap-1.5">
              {idea.reviewSessionId && <Button size="sm" onClick={() => openReview({ sessionId: idea.reviewSessionId })}>Mở hội đồng</Button>}
              {!idea.reviewSessionId && idea.status === "picked" && <Button size="sm" onClick={() => openReview({ ideaId: idea.id })}>Đưa vào hội đồng</Button>}
              {!idea.reviewSessionId && idea.status !== "dropped" && <Button size="sm" variant="ghost" onClick={() => setStatus(idea.id, "dropped")}>Bỏ</Button>}
              {idea.status !== "picked" && idea.status !== "used" && <Button size="sm" variant="default" onClick={() => setStatus(idea.id, "picked")}>Chọn viết</Button>}
            </div>
          )}
        </Card>
      ))}
      {!!results.data?.length && (
        <Card>
          <h3 className="m-0 mb-2 text-sm font-semibold">Kết quả 30 ngày</h3>
          <Table>
            <thead><tr><Th>Loại</Th><Th>Bài</Th><Th>Bình luận</Th><Th>SĐT</Th></tr></thead>
            <tbody>{results.data.map((r) => <tr key={r.category}><Td>{CATEGORY[r.category]}</Td><Td>{r.posts}</Td><Td>{r.comments}</Td><Td>{r.phones}</Td></tr>)}</tbody>
          </Table>
          <p className="m-0 mt-2 text-xs text-muted-foreground">SĐT chỉ đếm từ luật bình luận nên có thể thiếu.</p>
        </Card>
      )}
    </div>
  );
}

function PagePlanCard({ onFilled }: { onFilled: () => void }) {
  const { state } = useApp();
  const plan = useRemote(readPlan);
  const [chosen, setChosen] = useState("");
  const facebook = (state?.accounts ?? []).filter((a) => a.platform === "facebook");
  const accountId = chosen || plan.data?.target?.accountId || facebook[0]?.id || "";
  const destinations = useDestinations(accountId);
  const { fields, current, pages: known } = useFields();
  const { shown: pages, unassigned } = pagesOfField(destinations.data?.pages ?? [], known, current.id, fields.length);
  const planned = plan.data?.target?.accountId === accountId ? plan.data.target.targetId : "";
  // Page không có trong ô chọn thì để trống, không thì trình duyệt hiện Page đầu như đã chọn.
  const pageId = pages.some((p) => p.id === planned) ? planned : "";

  const save = async (body: unknown) => {
    try { await api("PATCH", "/api/page-plan", body); await plan.reload(); } catch (e) { toast((e as Error).message); }
  };
  const fill = async () => {
    const out = await api<{ created: number; missingIdeas: number }>("POST", "/api/page-plan/fill");
    toast(`Đã soạn ${out.created} bài chờ duyệt${out.missingIdeas ? `, còn thiếu ${out.missingIdeas} ý đã chọn` : ""}${out.created && plan.data?.images ? ". Ảnh đang được tạo, xem ở Hôm nay › Chờ duyệt" : ""}`);
    await plan.reload();
    onFilled();
  };

  return (
    <Card className="grid gap-2">
      <h3 className="m-0 text-sm font-semibold">Lịch 7 ngày cho Page</h3>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Tài khoản"><Select value={accountId} onChange={(e) => setChosen(e.target.value)}>{facebook.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}</Select></Field>
        <Field label="Page">
          <Select value={pageId} onChange={(e) => save({ target: { accountId, targetId: e.target.value, targetName: pages.find((p) => p.id === e.target.value)?.name ?? "" } })}>
            <option value="" disabled>{destinations.loading ? "Đang đọc Page…" : "Chọn Page"}</option>
            {pages.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
        </Field>
        <Field label="Ảnh AI mỗi bài">
          <Select value={plan.data?.images ?? 1} disabled={!plan.data} onChange={(e) => save({ images: Number(e.target.value) })}>
            <option value={0}>Không có ảnh</option>
            <option value={1}>1 ảnh</option>
            <option value={4}>4 ảnh (chậm, tốn lượt AI hơn)</option>
          </Select>
        </Field>
      </div>
      {destinations.error && <Alert variant="error">{destinations.error}</Alert>}
      <UnassignedPages count={unassigned} />
      {/* Page đang trong lịch thì không đổi lĩnh vực được, nên phải gỡ ra được. */}
      {fields.length > 1 && plan.data?.target && <Button size="sm" variant="ghost" className="justify-self-start" onClick={() => save({ target: null, enabled: false })}>Bỏ Page khỏi lịch</Button>}
      {plan.data?.lastError && <Alert variant="error">{plan.data.lastError}</Alert>}
      <Switch checked={!!plan.data?.enabled} disabled={!plan.data?.target} onChange={(enabled) => save({ enabled })}>Tự soạn bài chờ duyệt từ ý đã chọn</Switch>
      <p className="m-0 text-xs text-muted-foreground">Chỉ tự soạn ý loại Bài + ảnh. Loại khác đưa vào hội đồng.</p>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
        <span>{plan.data?.coveredUntil ? `Đủ bài tới ngày ${fullDate(plan.data.coveredUntil)}` : "Ngày mai chưa có bài"}</span>
        <ActionButton size="sm" disabled={!plan.data?.enabled} onAction={fill}>Soạn ngay</ActionButton>
      </div>
    </Card>
  );
}
