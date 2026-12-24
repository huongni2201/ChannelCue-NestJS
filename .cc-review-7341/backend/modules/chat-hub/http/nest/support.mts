import { applyDecorators, Controller, Req, Res, SetMetadata, UseFilters } from "@nestjs/common";
import { CHAT_HUB_PREFIX, RequestContext } from "../context.mjs";
import { ErrorsFilter } from "./errors.filter.mjs";

/** Provider token for the object `bootstrap()` returns (config, inbox, channels...). */
export const SERVICES = Symbol("SERVICES");

/**
 * open: webhooks and the web widget, answered before the tunnel check (reachable from the Internet).
 * public: every other route; the tunnel check already kept Internet requests out, so there is no login.
 */
export type AccessLevel = "open" | "public";
export const ACCESS_KEY = "kenh:access";
export const Access = (level: AccessLevel) => SetMetadata(ACCESS_KEY, level);

/** Paths served before the tunnel/session gate. Keep in sync with the `open` controllers. */
export const OPEN_PATH = /^\/(webhook\/(facebook|woocommerce|google-sheet|zalo-oa|post-sheet(\/media)?)|web\/.*)$/;

/**
 * Controller of Chat Hub: mounted under /chat-hub, plus the given extra mount points (use "" for the public root
 * URLs Zalo/Facebook/WooCommerce call: /webhook/..., /board/...). Its errors always answer `{ loi }`.
 */
export function ChatHubController(...mounts: string[]): ClassDecorator {
  const paths = [CHAT_HUB_PREFIX.slice(1), ...mounts];
  return applyDecorators(Controller(paths), UseFilters(ErrorsFilter));
}

/**
 * The handler receives a RequestContext and writes the response itself (status, headers, streams, replying
 * before slow work finishes). Asking Nest for the raw req/res switches off its own response handling.
 */
export function RawHandler(): MethodDecorator {
  return (target, key, descriptor: PropertyDescriptor) => {
    const handler = descriptor.value;
    Req()(target, key as string, 0);
    Res()(target, key as string, 1);
    descriptor.value = function (req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse) { return handler.call(this, new RequestContext(req, res)); };
  };
}
