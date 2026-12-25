import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException } from "@nestjs/common";
import { createLogger, errorMeta } from "../../../../infrastructure/logger.js";
import { RequestContext } from "../context.mjs";

const errLog = createLogger("chat-hub:error");

/** Every failure answers `{ loi }` as JSON: guard errors keep their status, anything else is a 500. */
@Catch()
export class ErrorsFilter implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const req = http.getRequest();
    const res = http.getResponse();
    if (res.headersSent) return res.end();
    const ctx = new RequestContext(req, res);
    if (error instanceof HttpException) return ctx.json(error.getStatus(), error.getResponse());
    errLog.error(`${req?.method || "?"} ${req?.url || "?"}: ${String((error as Error)?.message || error)}`, errorMeta(error));
    return ctx.json(500, { error: String((error as Error)?.message || error) });
  }
}
