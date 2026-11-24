import { CanActivate, ExecutionContext, HttpException, Inject, Injectable } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { ACCESS_KEY, type AccessLevel } from "./support.mjs";

/** Per-route access: owner-only needs the owner, any-session needs a login. Routes with no level are open to all. */
@Injectable()
export class AccessGuard implements CanActivate {
  constructor(@Inject(Reflector) private readonly reflector: Reflector) {}   // explicit token: no emitDecoratorMetadata here

  canActivate(context: ExecutionContext): boolean {
    const level = this.reflector.get<AccessLevel | undefined>(ACCESS_KEY, context.getHandler());
    if (level !== "any-session" && level !== "owner-only") return true;
    const session = context.switchToHttp().getRequest().session;
    if (!session) throw new HttpException({ loi: "Chưa đăng nhập." }, 401);
    if (level === "owner-only" && session.vai === "nv") throw new HttpException({ loi: "Tài khoản nhân viên chỉ dùng Hộp thư." }, 403);
    return true;
  }
}
