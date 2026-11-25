import type { Platform } from "./types.ts";

export const muse: Platform = {
  key: "muse",
  label: "Muse",
  cookieDomain: ".muse.ai",
  hosts: ["muse.ai", "meta.ai"],
  required: [],
  loginUrl: "https://muse.ai/",
};
