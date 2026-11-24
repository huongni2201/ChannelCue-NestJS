import { createContext, useContext } from "react";
import type { CauMau, NhanVien, TheKhach, Toi, TrangThai } from "@/lib/types";
import type { Draft, DraftBool, DraftStr } from "@/lib/draft";

export interface AppCtx {
  tt: TrangThai; nv: NhanVien[]; the: TheKhach[]; mau: CauMau[]; toi: Toi; tick: number;
  taiTrangThai: (dienForm?: boolean) => Promise<TrangThai>;
  draft: Draft | null;
  set: <K extends keyof Draft>(k: K, v: Draft[K]) => void;
  str: (k: DraftStr) => { value: string; onChange: (e: { target: { value: string } }) => void };
  chk: (k: DraftBool) => { checked: boolean; onChange: (e: { target: { checked: boolean } }) => void };
  luu: () => Promise<void>;
  moCuoc: (khoa: string) => void;
}
export const AppContext = createContext<AppCtx | null>(null);
export const useApp = () => useContext(AppContext)!;
