# Ý tưởng, nuôi page và comment dạo — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mỗi tuần có ý tưởng kèm nguồn, page luôn đủ bài chờ duyệt cho 7 ngày tới, và kết quả bài cũ quay lại giúp chọn ý mới.

**Architecture:** Nối các phần đã có: `competitors.ts`, `lab.ts`, `posts.ts`, `best-time.ts`, `post-report.ts`, `campaigns.ts`. Thêm một kho ý tưởng trong store Social và hai ticker. Mọi bài do AI viết vào trạng thái `review`.

**Tech Stack:** Node 26, TypeScript strict, React 19, `node:test`. Không thêm dependency.

**Spec:** Không có spec riêng. Quyết định nằm ở mục dưới. Trạng thái: **chờ duyệt**. Làm sau `2026-12-22-rag-and-safe-auto-reply.md`.

## Quyết định

- Bài đăng và comment dạo **chờ duyệt** ở mọi chế độ, kể cả "AI tự chăm sóc". Đây là đề xuất, bạn chưa chốt. **Khác hiện tại:** nay chế độ đó cho chiến dịch bình luận chạy thẳng.
- Khởi đầu 1 bài/ngày/page. Tỷ lệ mỗi 10 bài: 4 hữu ích, 3 câu chuyện thật, 2 tương tác, 1 bán hàng.
- Nghiên cứu tuần dùng AI trình duyệt sẵn có. Không bật nhánh RevidAPI tính phí trong `market.mts`.
- Cả hai ticker mặc định **tắt**.
- Bản đầu chỉ lập lịch cho Facebook Page. Nền tảng khác dùng nút chuyển nội dung sẵn có.

## Global Constraints

- Không gọi AI, mạng hoặc nền tảng thật trong test.
- Không chép câu chữ của đối thủ. Dùng lại quy tắc trong `remakePrompt`.
- Giữ `checkAccount`, `recordAction`, `noteFailure` cho mọi thao tác nền tảng.
- Không tạo tương tác giả, seeding chéo hoặc né phát hiện, theo mục "Không làm" của `specs/2026-12-19-growth-roadmap-design.md`.
- Chỉ stage đúng tệp của task. Cây làm việc có thay đổi của phiên khác.

## Review Focus

- AI bịa nguồn hoặc link → ý tưởng đó bị loại (Task 2).
- Ticker chạy lại hoặc app khởi động lại → không sinh bài trùng ngày (Task 4).
- Bạn duyệt muộn nhiều bài cùng lúc → không đăng dồn trong một phút (Task 4).
- Page hoặc tài khoản đích bị xóa → dừng lập lịch và báo lỗi, không tạo bài mồ côi (Task 4).
- Ít hơn 5 bài có số liệu → giữ tỷ lệ mặc định, không kết luận sớm (Task 6).

---

### Task 1: Kho ý tưởng

**Files:**
- Create: `backend/modules/social/social/ideas.ts`, `backend/modules/social/http/routes/ideas.ts`
- Modify: `backend/modules/social/http/routes/index.ts`
- Test: `test/ideas.test.mts`

**Interfaces:**

```ts
type IdeaCategory = "huu-ich" | "cau-chuyen" | "tuong-tac" | "ban-hang";
type IdeaSource = { kind: "competitor" | "question" | "trend"; ref: string; text: string };
interface Idea { id: string; title: string; angle: string; why: string; category: IdeaCategory;
  sources: IdeaSource[]; status: "new" | "picked" | "dropped" | "used"; postId?: string; createdAt: string }
listIdeas(status?: Idea["status"]): Idea[]
addIdeas(input: Omit<Idea, "id" | "status" | "createdAt">[], now?: number): { added: Idea[]; duplicates: number }
updateIdea(id: string, patch: { status?: Idea["status"]; title?: string; angle?: string }): Idea
```

Route: `GET /api/ideas?status=`, `PATCH /api/ideas/:id`.

- [ ] **Step 1: Viết test thất bại.** `addIdeas` hai lần cùng danh sách → lần hai `added.length === 0`. "Mẹo giặt áo thun" và "Mẹo giặt áo thun trắng" → trùng. Ý đã quá 60 ngày → được thêm lại. Loại ý thiếu nguồn hoặc sai `category`. Giữ tối đa 300, bỏ `dropped` cũ nhất trước và không bao giờ bỏ `picked`.
- [ ] **Step 2: Chạy, xác nhận FAIL.** Run: `npm run build:backend && node --test test/ideas.test.mts`
- [ ] **Step 3: Viết module và route.** Trùng khi độ phủ từ của tiêu đề, đã bỏ dấu, từ 0.7 trở lên trên tập nhỏ hơn. Lưu ở `getDb().ideas`.
- [ ] **Step 4: Chạy lại.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(social): kho ý tưởng nội dung`

### Task 2: Sinh ý tưởng hằng tuần từ tín hiệu thật

**Files:**
- Create: `backend/modules/social/social/idea-generator.ts`
- Modify: `backend/modules/social/queue/boot.ts`, `backend/modules/social/http/routes/ideas.ts`, `backend/modules/chat-hub/public-api.mts`, `backend/modules/chat-hub/bootstrap.mts`
- Test: `test/idea-generator.test.mts`

**Interfaces:**
- Consumes: `addIdeas` (Task 1), `findOutliers`, `listCompetitors`, `askWebChat`.
- Produces: `listKnowledgeGaps(days: number): Promise<{ id: string; question: string }[]>` ở `public-api.mts`, đọc `Inbox.listLessons("thieu")`; `collectSignals(now?: number): Promise<IdeaSource[]>`; `generateIdeas(deps?: { ask: typeof askWebChat }): Promise<{ added: number; rejected: number }>`; `startIdeas(): void`. Cài đặt `db.settings.ideas = { enabled: false, lastRunAt: null }`. Route `POST /api/ideas/generate`.

- [ ] **Step 1: Viết test thất bại**

```ts
test('gom bài đối thủ nổi bật và câu khách hỏi 14 ngày', ...);
test('che SĐT và bỏ tên khách trước khi gửi AI', ...);          // prompt không chứa '0912345678' và author
test('ý trỏ tới nguồn không có trong tín hiệu bị loại', ...);   // rejected === 1
test('AI trả sai JSON thì không ghi gì và báo lỗi', ...);
test('ticker không chạy lại trước 7 ngày', ...);
```

- [ ] **Step 2: Chạy, xác nhận FAIL.** Run: `npm run build:backend && node --test test/idea-generator.test.mts`
- [ ] **Step 3: Viết `collectSignals`.** Bài đối thủ: so mỗi bài trong 14 ngày với phần còn lại bằng `findOutliers`. Câu hỏi: tin hộp thư có dấu hỏi cộng `listKnowledgeGaps(14)`. Mỗi loại tối đa 15.
- [ ] **Step 4: Viết `generateIdeas`.** Một lượt AI kèm `javis.context()`, 12 tiêu đề gần nhất và tín hiệu đánh số. Yêu cầu 10 ý, đúng tỷ lệ loại bài, JSON trỏ số nguồn. Ý loại `trend` phải có link `https`. Lưu text nguồn trend với tiền tố "AI tìm, chưa kiểm chứng".
- [ ] **Step 5: Đăng ký ticker** một giờ một nhịp trong `boot.ts`. Lượt lỗi thử lại sau 6 giờ. Không chạy hai lượt chồng nhau.
- [ ] **Step 6: Chạy lại.** Expected: PASS.
- [ ] **Step 7: Commit** `feat(social): sinh ý tưởng hằng tuần có nguồn`

### Task 3: Màn hình Ý tưởng

**Files:**
- Create: `frontend/src/features/ideas/index.tsx`
- Modify: `shared/nav.ts`, `frontend/src/app/routing/registry.tsx`
- Test: `test/dashboard-nav.test.mts`, `test/dashboard-routes.test.mts`

**Interfaces:**
- Consumes: route của Task 1 và 2. Trang có key `ideas`, slug `ideas`, đứng đầu hub Đăng bài.

```text
Ý tưởng                              [Tạo ý tưởng tuần này]
[Mới 8] [Đã chọn 3] [Đã dùng] [Đã bỏ]
┌───────────────────────────────────────────────┐
│ Hữu ích · Cách chọn size khi mua online       │
│ Vì sao: 6 khách hỏi size trong 14 ngày        │
│ Nguồn: câu hỏi của khách (6)                  │
│                             [Bỏ]  [Chọn viết] │
└───────────────────────────────────────────────┘
```

- [ ] **Step 1:** Thêm key vào `nav.ts`. Run: `npm run build:backend && node --test test/dashboard-nav.test.mts`. Expected: FAIL vì registry chưa có trang.
- [ ] **Step 2:** Viết trang bằng `useRemote`, `ActionButton`, `Card` sẵn có. Trạng thái rỗng dẫn tới "Thêm Page đối thủ". Nguồn có link thì mở tab mới.
- [ ] **Step 3:** Run: `npm run build:frontend && node --test test/dashboard-nav.test.mts test/dashboard-routes.test.mts`. Expected: PASS.
- [ ] **Step 4:** Xem ở 375px và desktop, dùng được bằng bàn phím.
- [ ] **Step 5: Commit** `feat(web): màn hình Ý tưởng`

### Task 4: Từ ý tưởng tới lịch 7 ngày

**Files:**
- Create: `backend/modules/social/social/page-plan.ts`
- Modify: `backend/modules/social/queue/boot.ts`, `backend/modules/social/http/routes/ideas.ts`, `backend/modules/social/social/customer-care.ts` (`approvePending`, nhánh `po`), `frontend/src/features/ideas/index.tsx`
- Test: `test/page-plan.test.mts`

**Interfaces:**
- Consumes: `listIdeas`, `updateIdea`, `createPost`, `bestTime`, `slotBusy`.
- Produces: `db.settings.pagePlan = { enabled: false, target: { accountId, type: "page", targetId, targetName } | null }`; `pickNextIdea(ideas: Idea[], recent: IdeaCategory[]): Idea | null`; `fillCalendar(now?: Date, deps?: { ask: typeof askWebChat }): Promise<{ created: number; missingIdeas: number }>`; `startPagePlan(): void`. Bài mang `source: "idea"` và `ideaId`. Route `GET/PUT /api/page-plan`.

- [ ] **Step 1: Viết test thất bại**

```ts
test('tạo đủ bài review cho 7 ngày, mỗi ngày một bài', ...);
test('chạy hai lần không sinh thêm bài', ...);                // lần hai created === 0
test('ngày đã có bài thủ công thì bỏ qua', ...);
test('không đủ ý tưởng thì báo số thiếu, không bịa', ...);    // missingIdeas === 5
test('AI lỗi giữa chừng: ý chưa viết vẫn là picked', ...);
test('đích đã bị xóa thì tắt kế hoạch và ghi lỗi', ...);
test('duyệt muộn hai bài thì hai giờ đăng cách nhau ít nhất 3 giờ', ...);
```

- [ ] **Step 2: Chạy, xác nhận FAIL.** Run: `npm run build:backend && node --test test/page-plan.test.mts`
- [ ] **Step 3: Viết `fillCalendar`.** Đếm cả bài `review`, vì `slotBusy` chỉ tính `scheduled`, `publishing`, `published`. Giờ đăng lấy giờ tốt nhất đầu tiên của page. Tạo từng bài một và đặt ý thành `used` cùng `postId` ngay sau `createPost`. `clean` trong `posts.ts` bỏ trường lạ, nên gán `ideaId` bằng `Object.assign` rồi `saveDb`, như `agentRun` ở `agent-tools.ts`.
- [ ] **Step 4: Viết `pickNextIdea`.** Chọn loại đang thiếu nhất so với tỷ lệ 4/3/2/1 trong 10 bài gần nhất. Hòa thì lấy ý cũ nhất. Chỉ dùng ý `picked`.
- [ ] **Step 5: Sửa duyệt muộn.** Chỉ với `source: "idea"`: dời sang khung trống kế tiếp. Bài khác giữ hành vi hiện tại.
- [ ] **Step 6: Đăng ký ticker** 6 giờ một nhịp. Màn Ý tưởng có công tắc, ô chọn Page và dòng "Đủ bài tới ngày …".
- [ ] **Step 7: Chạy lại cùng `test/publisher-queue.test.mts` và `test/evergreen.test.mts`.** Expected: PASS.
- [ ] **Step 8: Commit** `feat(social): tự lập lịch bài chờ duyệt từ ý tưởng`

### Task 5: Comment dạo có duyệt

**Files:**
- Modify: `backend/modules/social/social/campaigns.ts` (`campaignHow`), `backend/modules/social/social/customer-care.ts` (`autoTick`), `backend/modules/social/comment-prompt.txt`, `frontend/src/features/campaigns/index.tsx`
- Test: `test/campaign-approval.test.mts`

**Interfaces:**
- Produces: `campaignHow` trả `"queue"` ở `tu-dong`, trừ khi `campaign.autoApprove === true`. Trường mới mặc định `false`, bật phải có `confirmLive`.

- [ ] **Step 1: Viết test thất bại.** `tu-dong` không có `autoApprove` → `queue`. Có `autoApprove` → `live`. `autoTick` không tự duyệt `campaign_comment` của chiến dịch thiếu `autoApprove`. Chế độ `duyet` luôn `queue`. Chế độ `tay` giữ nguyên. AI trả `SKIP` → không có mục duyệt mới, lượt sau không hỏi lại bài đó.
- [ ] **Step 2: Chạy, xác nhận FAIL.** Run: `npm run build:backend && node --test test/campaign-approval.test.mts`
- [ ] **Step 3:** Sửa hai hàm trên. Chiến dịch cũ không có trường này sẽ chuyển sang chờ duyệt; ghi rõ trong ghi chú phát hành và trên thẻ chiến dịch.
- [ ] **Step 4:** Prompt: trả lời đúng câu hỏi của bài, tối đa 2 câu, không link, không giả làm khách, không chê đối thủ. Không giúp được gì thì trả `SKIP`. Prompt hiện **cấm** trả `SKIP` (dòng 10 và 41), nên AI phải bình luận mọi bài; bỏ hai dòng đó. Trong `campaigns.ts`, gặp `SKIP` thì ghi `done`, `record` trạng thái `skipped` và không xếp duyệt. Chiến dịch đã lưu `aiPrompt` riêng giữ nguyên prompt cũ.
- [ ] **Step 5:** Mặc định chiến dịch mới: 5 bình luận/ngày. Màn hình cảnh báo khi chọn tài khoản đang quản trị Page chính.
- [ ] **Step 6: Chạy lại.** Expected: PASS.
- [ ] **Step 7: Commit** `feat(social): comment dạo chờ duyệt theo mặc định`

### Task 6: Học từ kết quả

**Files:**
- Create: `backend/modules/social/social/idea-learning.ts`
- Modify: `backend/modules/social/social/idea-generator.ts`, `backend/modules/social/http/routes/ideas.ts`, `frontend/src/features/ideas/index.tsx`
- Test: `test/idea-learning.test.mts`

**Interfaces:**
- Consumes: `postFunnel(posts, items, leads, since)`, bài có `ideaId`.
- Produces: `categoryResults(since: number): { category: IdeaCategory; posts: number; comments: number; phones: number }[]`; `learningNote(rows): string`, rỗng khi tổng dưới 5 bài. Route `GET /api/ideas/results`.

- [ ] **Step 1: Viết test thất bại.** Cộng đúng theo loại. Một bài đăng nhiều nơi chỉ đếm một bài. Bài không có `ideaId` bị bỏ qua. 4 bài → `learningNote` rỗng. 5 bài → có nội dung và nêu số bài.
- [ ] **Step 2: Chạy, xác nhận FAIL.** Run: `npm run build:backend && node --test test/idea-learning.test.mts`
- [ ] **Step 3:** Viết hàm, nối `learningNote` vào prompt Task 2. Không tự đổi tỷ lệ 4/3/2/1; chỉ gợi ý để bạn quyết.
- [ ] **Step 4:** Màn Ý tưởng hiện bảng 30 ngày. Ghi rõ SĐT chỉ đếm từ luật bình luận, nên có thể thiếu.
- [ ] **Step 5: Chạy lại.** Expected: PASS.
- [ ] **Step 6: Commit** `feat(social): dùng kết quả bài cũ để gợi ý ý tưởng`

### Kiểm tra cuối

- [ ] `npm run typecheck`, rồi `npm test` trong bản sao cô lập.
- [ ] Cập nhật `docs/architecture.md` và `backend/modules/social/AGENTS.md` cho module mới.
- [ ] Chạy một tuần với bài chờ duyệt. Đếm số ý được chọn trên 10 và số bài phải sửa nhiều. Dưới 4 ý được chọn thì sửa tín hiệu và prompt trước khi mở rộng.

## Để sau

- Tự đăng không duyệt, lập lịch TikTok/Instagram, bình luận TikTok.
- Bật nghiên cứu qua RevidAPI: cần bạn đồng ý chi phí.
