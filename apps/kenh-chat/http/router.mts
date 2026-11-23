import type { RequestContext } from "./context.mjs";

/** public: ai cũng gọi được · any-session: chủ hoặc nhân viên đã đăng nhập · owner-only: chỉ chủ. */
export type Access = "public" | "any-session" | "owner-only";
export type Handler = (ctx: RequestContext) => Promise<unknown> | unknown;

interface Route { method: string; match: string | RegExp; access: Access; handler: Handler }

export class Router {
  private readonly routes: Route[] = [];

  /** `match` là chuỗi khớp chính xác; thêm "*" ở cuối để khớp tiền tố. Route đăng ký trước thắng. */
  add(method: string, match: string | RegExp, access: Access, handler: Handler): this {
    this.routes.push({ method, match, access, handler });
    return this;
  }

  /** false nếu không route nào khớp (người gọi tự trả 404). */
  async dispatch(ctx: RequestContext): Promise<boolean> {
    const route = this.routes.find((r) => (r.method === "*" || r.method === ctx.method) && this.matches(r.match, ctx.path));
    if (!route) return false;
    if (route.access !== "public") {
      if (!ctx.session) { ctx.json(401, { loi: "Chưa đăng nhập." }); return true; }
      if (route.access === "owner-only" && ctx.session.vai === "nv") { ctx.json(403, { loi: "Tài khoản nhân viên chỉ dùng Hộp thư." }); return true; }
    }
    await route.handler(ctx);
    return true;
  }

  private matches(match: string | RegExp, path: string): boolean {
    if (match instanceof RegExp) return match.test(path);
    return match.endsWith("*") ? path.startsWith(match.slice(0, -1)) : path === match;
  }
}
