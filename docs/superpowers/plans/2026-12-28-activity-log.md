# Nhật ký và tiến độ, đợt 1

Spec: `docs/superpowers/specs/2026-12-28-activity-log-design.md`

1. `backend/infrastructure/activity.ts`: `startActivity(scope, {ref,title,total}) → {meta, step(phase, done?), end()}`, `listActivities()`, `activityOf(ref)`. Gộp lỗi lặp trong `logger.ts`. Test: `test/activity.test.mts`.
2. `publisher.ts`, `post-rewrite.ts`: báo bước viết lại, đăng, nghỉ; mọi dòng log của bài mang `ref`.
3. `GET /api/activities`; `orchestrator.ts` gắn `progress` vào dòng bài; thẻ ở trang Điều phối; trang Nhật ký có khối "Đang chạy" và lọc theo mã.
4. `npm test`.

Lệch với spec: `activities` đi đường riêng `/api/activities`, không nhét vào trạng thái chung.
