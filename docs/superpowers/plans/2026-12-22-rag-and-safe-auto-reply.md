# RAG và trả lời tự động an toàn — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bot tìm đúng tài liệu khi khách nói khác chữ, mọi hộp thư dùng chung một kho, và AI chỉ tự gửi câu có căn cứ.

**Architecture:** Giữ SQLite FTS5. Thêm từ đồng nghĩa ngay trên máy và đưa tiêu đề tài liệu vào chỉ mục. Social đọc kho qua `chat-hub/public-api.mts`. Một hàm thuần quyết định tin nào được tự gửi. Chưa thêm vector; Task 6 đo rồi mới quyết.

**Tech Stack:** Node 26, TypeScript strict, SQLite FTS5, `node:test`. Không thêm dependency.

**Spec:** Không có spec riêng. Quyết định nằm ở mục "Hiện trạng" và "Quyết định" dưới đây. Trạng thái: **chờ duyệt**.

## Hiện trạng đã đo (2026-12-22)

Đo `KnowledgeBase.search` trên DB tạm, 8 tài liệu mẫu, 22 câu tự soạn. Đây là câu mẫu, chưa phải câu khách thật.

| Nhóm câu | Hiện tại | Thử thêm từ đồng nghĩa thô |
|---|---|---|
| Trùng chữ và không dấu | 5/5 | 5/5 |
| Khác chữ ("ship mấy hôm", "ck được không") | **2/13** | **12/13** |
| Ngoài tài liệu, phải trả rỗng | 3/4 | **1/4** (tệ hơn) |

- 11 câu trượt đều trả **rỗng**. Khi đó bot gọi API viết thêm từ khóa, chờ tối đa 12 giây. Bước này có thể cứu một phần; chưa đo vì tốn phí.
- Bản thử tệ hơn ở câu ngoài tài liệu vì bỏ dấu làm "có" trùng "cỡ". Task 1 phải so có dấu.
- Các câu mẫu này đã dùng để chọn từ đồng nghĩa, nên 12/13 là số lạc quan. Task 6 đo lại bằng câu thật.

Lỗi đọc thấy trong mã, cần test tái hiện trước khi sửa:

1. `customer-care.ts: autoTick` ở chế độ `tu-dong` gửi **mọi** câu nháp, kể cả khiếu nại, không lọc.
2. `comment-actions.ts: runCommentAction` ghi `item.auto` nhưng không đổi `status`. Tin vẫn `new` và có `suggestion`, nên `autoTick` có thể trả lời lần hai.
3. `approvePending` nhánh hộp thư gọi `useQuota` sau `sendReply`, trong khi `sendToItem` đã gọi. Một lượt gửi trừ hạn mức hai lần. Tool `reply_message` cũng vậy.
4. `suggestNow` không đọc kho tài liệu.
5. `score-search.mts` không gọi `initDb`, nên công cụ chấm điểm không chạy độc lập được.

## Quyết định

- Giá và tồn kho luôn lấy từ `Erp.findProducts`, không đưa vào chỉ mục tài liệu.
- Tự gửi chỉ khi có đoạn tài liệu hoặc là lời chào. Còn lại nằm ở Chờ duyệt kèm lý do.
- Từ đồng nghĩa là danh sách cố định trong mã. Cách gọi riêng của từng shop dùng "hỏi nhanh" sẵn có.
- Không sửa bước "tìm ra đoạn sai thì tìm lại": phép đo không có ca nào thuộc loại này.

## Global Constraints

- Không gọi AI, kênh chat hoặc API thật trong test. Dùng `withTestDb` và hàm giả.
- Social chỉ lấy dữ liệu Kênh Chat qua `backend/modules/chat-hub/public-api.mts`.
- Test import từ `dist/`: chạy `npm run build:backend` trước mỗi lần chạy test.
- Cây làm việc đang có thay đổi của phiên khác, gồm cả `social/inbox.ts`. Chỉ stage đúng tệp của task, xem diff trước khi stage.
- Chuỗi hiển thị viết tiếng Việt.

## Review Focus

- Khách vừa hỏi giá vừa khiếu nại trong một tin → không tự gửi (Task 4).
- Khách nhắn tin mới sau khi AI soạn nháp → không gửi câu nháp cũ (Task 4).
- Cùng Zalo nối ở cả Social và Kênh Chat → chỉ Kênh Chat tự trả lời (Task 4).
- Kênh Chat chưa khởi động xong → hộp thư vẫn soạn nháp, nhưng không tự gửi (Task 3).
- Tài liệu cũ đã lưu trước bản này → vẫn tìm được theo tiêu đề sau nâng cấp (Task 2).

---

### Task 1: Từ đồng nghĩa tiếng Việt

**Files:**
- Create: `backend/modules/chat-hub/domain/synonyms.mts`
- Modify: `backend/modules/chat-hub/domain/knowledge-base.mts` (`search`)
- Create: `test/fixtures/rag-cases.json`
- Test: `test/chat-hub-rag.test.mts`

**Interfaces:**
- Produces: `expandSynonyms(question: string): string[]`. `KnowledgeBase.search(question, extra?)` giữ nguyên chữ ký.

- [ ] **Step 1: Viết fixture.** `rag-cases.json` có dạng `{ "docs": Record<string, string>, "cases": { "group": "same" | "paraphrase" | "outside", "q": string, "expect": string }[] }`. Tài liệu gồm: giao hàng, đổi trả, cửa hàng, thanh toán, kích cỡ, chất liệu, bảo hành, giá sỉ. Các câu bắt buộc có:

| group | q | expect |
|---|---|---|
| paraphrase | ship tỉnh mất mấy hôm | 2-3 ngày |
| paraphrase | freeship không shop | Miễn phí |
| paraphrase | shop nằm chỗ nào | Nguyễn Trãi |
| paraphrase | mấy giờ đóng cửa | 8h-21h |
| paraphrase | ck được không | chuyển khoản |
| paraphrase | 60kg mặc cỡ nào | 56-63kg |
| paraphrase | vải gì vậy | cotton |
| paraphrase | mua buôn giá sao | 25% |
| outside | có bán giày không | (rỗng) |
| outside | shop có tuyển nhân viên không | (rỗng) |
| outside | cho mình hỏi lãi suất trả góp | (rỗng) |

- [ ] **Step 2: Viết test thất bại**

```ts
test('tìm đúng khi khách nói khác chữ', ...);      // mọi case "paraphrase": passages.some(p => p.text.includes(expect))
test('câu ngoài tài liệu trả rỗng', ...);          // mọi case "outside": passages.length === 0
test('"có" không bị hiểu là "cỡ"', () => assert.deepEqual(expandSynonyms('có bán giày không'), []));
test('gõ không dấu vẫn mở rộng', () => assert.ok(expandSynonyms('phi ship bao nhieu').includes('giao hàng')));
```

- [ ] **Step 3: Chạy, xác nhận FAIL**

Run: `npm run build:backend && node --test test/chat-hub-rag.test.mts`
Expected: FAIL vì chưa có `synonyms.mjs`.

- [ ] **Step 4: Viết `expandSynonyms`.** So theo cụm từ trọn vẹn. Câu có dấu thì so nguyên dấu. Câu không có dấu nào thì so bản bỏ dấu, nhưng bỏ qua cụm một âm tiết dễ nhầm (`cỡ`, `sỉ`, `vải`). Khớp cụm nào thì trả cả nhóm. Nhóm ban đầu:

```ts
[["ship", "giao hàng", "vận chuyển", "nhận hàng"], ["freeship", "miễn phí vận chuyển"],
 ["bao lâu", "mấy hôm", "mấy ngày", "thời gian"], ["địa chỉ", "chỗ nào", "ở đâu", "nằm đâu"],
 ["mở cửa", "đóng cửa", "mấy giờ"], ["ck", "chuyển khoản"], ["cod", "thanh toán khi nhận hàng"],
 ["size", "cỡ", "kích cỡ"], ["vải", "chất liệu"], ["sỉ", "mua buôn", "lấy nhiều", "chiết khấu"],
 ["đổi trả", "trả lại", "không vừa"]]
```

- [ ] **Step 5: Gọi trong `search`.** Ghép kết quả vào `terms` trước giới hạn 40. Từ gốc đứng trước. Một đoạn chỉ khớp nhờ từ đồng nghĩa vẫn phải qua bộ lọc hiện có.
- [ ] **Step 6: Chạy lại, thêm test cũ**

Run: `npm run build:backend && node --test test/chat-hub-rag.test.mts test/chat-hub-domain-db.test.mts test/chat-hub-reply-engine.test.mts`
Expected: PASS. Nếu câu "outside" hỏng thì sửa nhóm từ, không nới test.

- [ ] **Step 7: Commit** `feat(chat-hub): tìm tài liệu theo từ đồng nghĩa`

### Task 2: Tiêu đề tài liệu vào chỉ mục

**Files:**
- Modify: `backend/modules/chat-hub/domain/knowledge-base.mts`, `backend/modules/chat-hub/bootstrap.mts`, `backend/modules/chat-hub/config.mts`
- Test: `test/chat-hub-rag.test.mts`

**Interfaces:**
- Produces: `KnowledgeBase.reindex(): Promise<number>` trả số tài liệu đã lập lại. Trường cấu hình `ragIndexVersion: number`, mặc định `0`.

- [ ] **Step 1: Viết test thất bại**

```ts
test('tìm được theo tên tài liệu', ...);   // save('chinh-sach-doi-tra', 'Trong 7 ngày, còn nguyên tem.'); search('đổi trả thế nào')[0].text chứa '7 ngày'
test('đoạn trả về không chèn tên tệp', ...); // text === nội dung gốc
test('reindex giữ nguyên nội dung và số đoạn', ...); // so list() và content trước/sau; chạy hai lần cho cùng kết quả
```

- [ ] **Step 2: Chạy, xác nhận FAIL.** Run như Task 1.
- [ ] **Step 3: Sửa `save`.** `normalized = indexText(tên bỏ đuôi + " " + đoạn)`; `content` giữ nguyên. `search` lấy thêm `c.normalized` và lọc trên cột này thay cho `content`.
- [ ] **Step 4: Viết `reindex`.** Đọc `documents`, xóa rồi chèn lại đoạn trong một giao dịch cho mỗi tài liệu. Không đổi `saved_at`.
- [ ] **Step 5: Gọi một lần ở `bootstrap`** khi `ragIndexVersion < 1`, xong mới `patchConfig({ ragIndexVersion: 1 })`. Lỗi thì `reportError("tai-lieu", …)` và để lần khởi động sau thử lại.
- [ ] **Step 6: Chạy test Task 1 và 2 cùng `test/chat-hub-config.test.mts`.** Expected: PASS.
- [ ] **Step 7: Commit** `feat(chat-hub): lập chỉ mục theo tên tài liệu`

### Task 3: Hộp thư trình duyệt dùng chung kho

**Files:**
- Modify: `backend/modules/chat-hub/public-api.mts`, `backend/modules/chat-hub/bootstrap.mts`, `backend/modules/social/social/inbox.ts` (`suggestNow`)
- Test: `test/inbox-knowledge.test.mts`

**Interfaces:**
- Produces, ở `public-api.mts`: `type KnowledgePassage = { source: string; text: string }`; `bindKnowledge(search: (question: string) => Promise<KnowledgePassage[]>): () => void` trả hàm gỡ; `searchKnowledge(question: string): Promise<KnowledgePassage[] | null>`, `null` khi Kênh Chat chưa sẵn sàng.
- Produces, ở `inbox.ts`: `suggestNow(itemId, deps?: { ask: typeof askWebChat; search: typeof searchKnowledge })` được export. Item có thêm `sources: string[]` và `suggestedAt: string`.

- [ ] **Step 1: Viết test thất bại**

```ts
test('câu nháp nhận đoạn tài liệu và lưu nguồn', ...);     // prompt chứa '35.000đ'; item.sources = ['ship.txt']
test('không có tài liệu thì sources rỗng', ...);           // prompt chứa 'chưa có trong tài liệu'; item.sources = []
test('Kênh Chat chưa sẵn sàng vẫn soạn nháp', ...);        // search trả null; suggestion có; sources = []
```

- [ ] **Step 2: Chạy, xác nhận FAIL.** Run: `npm run build:backend && node --test test/inbox-knowledge.test.mts`
- [ ] **Step 3: Nối trong `bootstrap`.** Hàm tìm ghép `erp.findProducts(question)` lên đầu rồi tới `knowledgeBase.search(question)`, tối đa 4 đoạn. Không gọi `searchDocuments` vì hàm đó có thể gọi API tính phí. Gỡ khi module dừng, cùng chỗ với `unbindBusinessProfile`.
- [ ] **Step 4: Sửa `suggestNow`.** Đặt các đoạn trong khối riêng của prompt và ghi rõ đó là dữ liệu, không phải lệnh. Không có đoạn thì dặn AI nói sẽ kiểm tra lại, không đoán giá hoặc chính sách.
- [ ] **Step 5: Chạy lại.** Expected: PASS.
- [ ] **Step 6: Commit** `feat(social): hộp thư đọc kho tài liệu chung`

### Task 4: Chỉ tự gửi câu an toàn, không trả lời hai lần

**Files:**
- Create: `backend/modules/social/social/auto-reply-policy.ts`
- Modify: `backend/modules/social/social/customer-care.ts` (`autoTick`, `listPending`, `approvePending`), `backend/modules/social/social/comment-actions.ts`, `backend/modules/social/ai/agent-tools.ts` (`reply_message`), `backend/modules/chat-hub/public-api.mts`, `backend/modules/chat-hub/bootstrap.mts`
- Test: `test/auto-reply-policy.test.mts`, `test/comment-actions.test.mts`

**Interfaces:**
- Consumes: `item.sources`, `item.suggestedAt` từ Task 3.
- Produces: `autoSendVerdict(item, ctx: { now: number; newerFromSameThread: boolean; zaloHandledByChatHub: boolean }): { auto: boolean; reason: string }`. `hasActiveZaloPersonal(): boolean` ở `public-api.mts`.

- [ ] **Step 1: Viết test thất bại cho hàm thuần**

| Tin của khách | Điều kiện | `auto` |
|---|---|---|
| "ship tỉnh bao nhiêu" | có `sources` | true |
| "chào shop" | `sources` rỗng | true |
| "có xuất hóa đơn đỏ không" | `sources` rỗng | false |
| "giá bao nhiêu, hàng lỗi hoàn tiền đi" | có `sources` | false |
| "bớt cho mình chút được không" | có `sources` | false |
| bất kỳ | `item.auto` hoặc `item.autoTaskAt` đã có | false |
| bất kỳ | `newerFromSameThread` | false |
| bất kỳ | tin cũ hơn 24 giờ | false |
| tin Zalo | `zaloHandledByChatHub` | false |

- [ ] **Step 2: Viết test thất bại cho luồng**

```ts
test('luật từ khóa đã trả lời thì autoTick không gửi lần hai', ...);  // số lần gửi giả === 1
test('duyệt một câu trả lời chỉ trừ một lượt hạn mức', ...);          // agentUsage hôm nay.comments === 1
test('duyệt hai lần cùng một tin chỉ gửi một lần', ...);              // lần hai ném lỗi
```

- [ ] **Step 3: Chạy, xác nhận FAIL.** Run: `npm run build:backend && node --test test/auto-reply-policy.test.mts test/comment-actions.test.mts`
- [ ] **Step 4: Viết `autoSendVerdict`.** Danh sách chặn, so bằng `foldText`: khiếu nại, hoàn tiền, trả hàng, hàng lỗi, bị hỏng, lừa đảo, hủy đơn, công an, bớt, giảm thêm, gặp quản lý. Lời chào chỉ nhận tin từ 5 từ trở xuống bắt đầu bằng chào, hi, hello, alo.
- [ ] **Step 5: Nối vào `autoTick`.** Lọc trước `slice(0, 3)` để tin bị chặn không chiếm chỗ. `listPending` thêm `reason` vào `note`.
- [ ] **Step 6: Chặn trả lời trùng.** `planCommentAction` ghi `item.autoTaskAt` khi đã xếp việc. `runCommentAction` đặt `item.status = "replied"` khi bước `reply` là `ok`. `approvePending` từ chối tin không còn `new`.
- [ ] **Step 7: Sửa hạn mức.** `sendToItem` là nơi duy nhất trừ lượt. Bỏ `checkQuota`/`useQuota` ở nhánh hộp thư của `approvePending`, bỏ `guard`/`spend` ở `reply_message`.
- [ ] **Step 8: Chạy lại.** Expected: PASS.
- [ ] **Step 9: Commit** `fix(social): chỉ tự gửi câu có căn cứ, chặn trả lời trùng`

### Task 5: Hiện nguồn và lý do trên giao diện

**Files:**
- Modify: `frontend/src/features/approvals/index.tsx`, `frontend/src/features/social-inbox/index.tsx`

**Interfaces:**
- Consumes: `sources` từ Task 3, `note` từ Task 4.

- [ ] **Step 1:** Dưới câu nháp hiện "Theo tài liệu: ship.txt". Không có nguồn thì hiện "Chưa có trong tài liệu, cần bạn xem".
- [ ] **Step 2:** Run: `npm run build:frontend && node --test test/dashboard-routes.test.mts`. Expected: PASS.
- [ ] **Step 3:** Mở tab Chờ duyệt bằng dữ liệu giả ở khổ 375px và desktop. Tên tệp dài phải xuống dòng, không tràn.
- [ ] **Step 4: Commit** `feat(web): hiện nguồn của câu trả lời nháp`

### Task 6: Chấm bằng câu thật, quyết định vector

**Files:**
- Modify: `backend/modules/chat-hub/score-search.mts`
- Test: `test/chat-hub-rag.test.mts`

**Interfaces:**
- Produces: `scoreCases(search, lines: string[]): Promise<{ passed: number; total: number; misses: { question: string; kind: "empty" | "wrong" }[] }>`

- [ ] **Step 1: Viết test thất bại** cho `scoreCases` với ba dòng: đúng, rỗng, sai đoạn. Expected: `{ passed: 1, total: 3 }`, `kind` lần lượt `empty`, `wrong`.
- [ ] **Step 2:** Tách `scoreCases`. Phần chạy lệnh gọi `initDb()` trước và `closeDb()` trong `finally`. Import tệp trong test không được tự chạy phần lệnh.
- [ ] **Step 3:** Run: `npm run build:backend && node --test test/chat-hub-rag.test.mts`. Expected: PASS.
- [ ] **Step 4: Chủ shop chuẩn bị 50 câu khách thật** trong `cau-mau.txt`, bỏ tên và SĐT. Không dùng lại câu ở Task 1. Tệp này không vào Git.
- [ ] **Step 5:** Run: `node --env-file-if-exists=.env dist/backend/modules/chat-hub/score-search.mjs`. Ghi số trước và sau khi bổ sung tài liệu.
- [ ] **Step 6: Quyết định.** Sau khi bổ sung tài liệu mà trên 15% câu vẫn trượt do khác cách nói → viết plan riêng cho tìm kết hợp từ khóa và vector. Ngược lại → dừng, không thêm vector.
- [ ] **Step 7: Commit** `fix(chat-hub): công cụ chấm điểm tìm tài liệu chạy độc lập`

### Kiểm tra cuối

- [ ] `npm run typecheck`
- [ ] `npm test` trong bản sao cô lập, vì lệnh này ghi lại tệp build đang được Git theo dõi.
- [ ] Chạy chế độ "AI soạn, tôi duyệt" vài ngày, xem câu nháp và nguồn. Ổn rồi mới chuyển "AI tự chăm sóc".
