import { Req, Res, SetMetadata } from "@nestjs/common";
import { RequestContext } from "../context.mjs";

/** Provider token for the object `bootstrap()` returns (config, inbox, channels...). */
export const SERVICES = Symbol("SERVICES");

/**
 * open: webhooks and the web widget, answered before any tunnel/session check.
 * public: after the tunnel check, session optional.  any-session: owner or staff.  owner-only: owner.
 */
export type AccessLevel = "open" | "public" | "any-session" | "owner-only";
export const ACCESS_KEY = "kenh:access";
export const Access = (level: AccessLevel) => SetMetadata(ACCESS_KEY, level);

/** Paths served before the tunnel/session gate. Keep in sync with the `open` controllers. */
export const OPEN_PATH = /^\/(webhook\/(facebook|woocommerce|google-sheet|zalo-oa)|api\/sheet-sync\/posts|web\/.*)$/;

/**
 * The handler receives a RequestContext and writes the response itself (status, headers, streams, replying
 * before slow work finishes). Asking Nest for the raw req/res switches off its own response handling.
 */
export function RawHandler(): MethodDecorator {
  return (target, key, descriptor: PropertyDescriptor) => {
    const handler = descriptor.value;
    Req()(target, key as string, 0);
    Res()(target, key as string, 1);
    descriptor.value = function (req, res) { return handler.call(this, new RequestContext(req, res)); };
  };
}
