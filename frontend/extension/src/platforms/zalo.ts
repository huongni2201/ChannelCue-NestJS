import type { Platform } from "./types.ts";

export const zalo: Platform = {
  key: "zalo",
  label: "Zalo",
  cookieDomain: ".zalo.me",
  hosts: ["zalo.me"],
  required: ["zpsid"],
  loginUrl: "https://chat.zalo.me/",
};
