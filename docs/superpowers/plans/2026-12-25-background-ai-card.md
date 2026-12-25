# Thẻ "AI chạy ngầm" Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Không dùng subagent (người dùng yêu cầu). Không commit khi chưa được bảo.

**Goal:** dashboard xem, sửa, tắt được các cấu hình AI đang ẩn.

**Architecture:** tắt lịch và sửa giọng kênh dùng lại `POST /api/post-channels`. Thêm `/api/ai-staff` cho nhân viên AI. Một thẻ React mới.

**Tech Stack:** Nest controller, React, node:test.

**Spec:** ../specs/2026-12-25-background-ai-card-design.md

## Global Constraints
- Không có nút bật lịch. Không đổi hợp đồng `/api/post-channels`, `/api/erp/*`.
- Việc riêng tối đa 2000 ký tự, tên model tối đa 100.

## Review Focus
- Tắt lịch không được làm mất giờ, chủ đề, kênh đã đặt (test ở Task 1).
- Model đã lưu không có trong danh sách chọn: ô chọn vẫn giữ, không tự đổi.
- Trang tự tải lại trạng thái: không đè chữ đang gõ.
- Xoá trắng ô giọng kênh: lưu thành rỗng.
- Không đọc được danh sách nhân viên AI: phần lịch và kênh vẫn dùng được.

### Task 1: API nhân viên AI
**Files:** Modify `backend/modules/chat-hub/http/controllers/staff.controller.mts`; Test `test/chat-hub-ai-staff-settings.test.mts`.
**Produces:** `GET /api/ai-staff` → `{ staff: [{ id, name, task, model }] }`; `POST /api/ai-staff` `{ id, task, model }` → 200 | 400 (JSON hỏng) | 404 (không phải nhân viên AI).
- [ ] Test: liệt kê 6; lưu giữ nguyên trường khác; cắt 2000; `nv1` → 404, không ghi; JSON hỏng → 400; tắt lịch giữ thông số.
- [ ] Chạy, thấy đỏ. Viết hai handler. Chạy, thấy xanh.

### Task 2: Thẻ giao diện
**Files:** Create `frontend/src/features/chat-hub/background-ai-card.tsx`; Modify `api.ts`, `types.ts`, `reply-settings.tsx`.
**Consumes:** API ở Task 1; `status.config.lichTuDong`; `status.kenhDang`.
- [ ] `npm run typecheck`, `npm run build:frontend` sạch.
- [ ] Mở bằng dữ liệu giả trong thư mục tạm, bấm: tắt lịch, lưu giọng kênh, lưu việc riêng.
- [ ] `node --test test/*.test.mts` xanh hết.
