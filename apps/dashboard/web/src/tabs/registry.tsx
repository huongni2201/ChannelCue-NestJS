import type { ComponentType } from "react";
import type { EmbedSpec } from "@/components/embed-frame";
import { EngageTab } from "./engage";

// Page key -> how it is shown. A page with neither `component` nor `embed` still runs in the old dashboard (/cu/).
// To port a page: add `component`; when none are left without one, delete public/*.ts (plan Task 16).
export interface PageDef { component?: ComponentType; embed?: EmbedSpec }

// Kênh Chat shows only its chat inbox: hide its sidebar/header and pin the route (as public/khung.ts did).
const KENH_CHAT: EmbedSpec = {
  src: "/kenh-chat/bang/#/hop-chat",
  hash: "#/hop-chat",
  css: "aside{display:none!important}header.jv-glass{display:none!important}main{padding-left:0!important;padding-right:0!important}",
};

export const PAGES: Record<string, PageDef> = {
  engage: { component: EngageTab },
  "kenh-chat": { embed: KENH_CHAT },
  "dung-video": { embed: { src: "/dung-video/" } },
};
