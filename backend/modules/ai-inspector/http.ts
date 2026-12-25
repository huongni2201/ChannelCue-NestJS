// Phần HTTP dùng chung của AI Inspector: chỉ phục vụ trên máy này, lỗi dạng { error }, kiểm đầu vào.
import type { IncomingMessage } from 'node:http';
import { type ArgumentsHost, BadRequestException, type CanActivate, Catch, type ExceptionFilter, type ExecutionContext, ForbiddenException, HttpException, PayloadTooLargeException } from '@nestjs/common';
import type { Response } from 'express';
import type { z } from 'zod';
import { createLogger, errorMeta } from '../../infrastructure/logger.js';
import { isForwarded } from '../../infrastructure/net-guard.js';

const log = createLogger('ai-inspector');

/**
 * Lớp chặn riêng, ngoài cổng chung ở server.ts: cổng chung so đường dẫn đã chuẩn hoá nên đường dẫn chứa `..\`
 * có thể được coi là /chat-hub trong khi Nest vẫn khớp route này. Ở đây mọi request qua đường hầm đều bị từ chối.
 */
export class LocalOnlyGuard implements CanActivate {
  canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<IncomingMessage>();
    const host = String(request.headers.host || '').replace(/:\d+$/, '');
    if (isForwarded(request.headers) || !/^(127\.0\.0\.1|localhost|\[::1\])$/.test(host)) throw new ForbiddenException('Chỉ mở trên máy này.');
    context.switchToHttp().getResponse<Response>().setHeader('Cache-Control', 'no-store');
    return true;
  }
}

@Catch()
export class ErrorBodyFilter implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>();
    const status = error instanceof HttpException ? error.getStatus() : 500;
    if (status === 500) log.error('Lỗi API AI Inspector', errorMeta(error));
    if (!response.headersSent) response.status(status).json({ error: error instanceof HttpException ? error.message : 'Lỗi máy chủ' });
  }
}

export function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  // Chỉ nêu tên trường, không lặp lại giá trị người gọi gửi.
  const fields = [...new Set(result.error.issues.map((i) => i.path.join('.') || 'dữ liệu'))].join(', ');
  throw new BadRequestException(`Tham số không hợp lệ: ${fields}`);
}

export async function readJsonBody(request: IncomingMessage, limit: number): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += (chunk as Buffer).length;
    if (size > limit) throw new PayloadTooLargeException('Yêu cầu quá lớn');
    chunks.push(chunk as Buffer);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); }
  catch { throw new BadRequestException('JSON không hợp lệ'); }
}
