import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException } from "@nestjs/common";
import { RequestContext } from "../context.mjs";

/** Every failure answers `{ loi }` as JSON: guard errors keep their status, anything else is a 500. */
@Catch()
export class ErrorsFilter implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const res = http.getResponse();
    if (res.headersSent) return res.end();
    const ctx = new RequestContext(http.getRequest(), res);
    if (error instanceof HttpException) return ctx.json(error.getStatus(), error.getResponse());
    return ctx.json(500, { loi: String((error as Error)?.message || error) });
  }
}
