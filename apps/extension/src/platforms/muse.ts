import type { Platform } from "./types.ts";

export const muse: Platform = {
  key: "muse",
  label: "Muse",
  cookieDomain: ".meta.ai",
  hosts: ["meta.ai"],
  required: ["abra_sess"],
  loginUrl: "https://www.meta.ai/",
};
