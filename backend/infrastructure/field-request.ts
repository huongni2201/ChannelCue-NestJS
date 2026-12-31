// Đọc mã lĩnh vực giao diện gửi lên và chạy phần còn lại của request trong lĩnh vực đó.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { FIELD_HEADER } from '../../shared/fields.js';
import { FIELD_GONE, hasField, runInField } from './fields.js';
import { isForwarded } from './net-guard.js';

/** Đường dẫn nội dung theo lĩnh vực đang chọn; còn lại (bot, Hộp thư, CRM, trợ lý) luôn chạy ở mặc định. */
export const FIELD_PATHS = /^\/(api\/(business|brain|write|research|lab|ideas|page-plan|competitors|posts|evergreen|content-review)|chat-hub\/api\/(business-profile|status)|video-studio)(\/|$)/;

export function fieldMiddleware(req: IncomingMessage, res: ServerResponse, next: () => void) {
  const header = req.headers[FIELD_HEADER];
  if (header === undefined || isForwarded(req.headers)) return next();
  const { pathname } = new URL(req.url || '/', 'http://127.0.0.1');
  // /api/fields phải đọc được cả khi trình duyệt còn nhớ một lĩnh vực đã xoá.
  if (/^\/api\/fields(\/|$)/.test(pathname)) return next();
  const id = String(header);
  if (!hasField(id)) {
    res.writeHead(400, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    return void res.end(JSON.stringify({ error: FIELD_GONE }));
  }
  if (!FIELD_PATHS.test(pathname)) return next();
  runInField(id, next);
}
