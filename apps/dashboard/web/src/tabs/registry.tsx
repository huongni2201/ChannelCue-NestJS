import type { ComponentType } from "react";
import type { EmbedSpec } from "@/components/embed-frame";
import { AgentTab } from "./agent";
import { CampaignsTab } from "./campaigns";
import { EngageTab } from "./engage";
import { AccountsTab } from "./system/accounts";
import { JobsTab } from "./system/jobs";
import { LogsTab } from "./system/logs";
import { OpsTab } from "./system/ops";
import { OverviewTab } from "./system/overview";
import { SettingsTab } from "./system/settings";
import { ApprovalsTab } from "./approvals";
import { CalendarTab } from "./planner/calendar";
import { GroupFeedTab } from "./planner/groupfeed";
import { HuntTab } from "./planner/leads";
import { BumpTab } from "./marketing/bump";
import { GroupsTab } from "./marketing/groups";
import { LeadsTab } from "./marketing/leads";
import { RadarTab } from "./marketing/radar";
import { RotateTab } from "./marketing/rotate";
import { BusinessTab } from "./lab/business";
import { ResearchTab } from "./lab/research";
import { VideoLabTab } from "./lab/video";
import { BrainTab } from "./javis/brain";
import { ChatbotTab } from "./javis/chatbot";
import { RemarketingTab } from "./javis/remarketing";
import { SkillsTab } from "./javis/skills";
import { WebhooksTab } from "./javis/webhooks";
import { WriteTab } from "./javis/write";
import { OutreachTab } from "./chamkhach";
import { OrchestratorTab } from "./orchestrator";
import { InboxComments, InboxMessages } from "./inbox";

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
  agent: { component: AgentTab },
  campaigns: { component: CampaignsTab },
  orchestrator: { component: OrchestratorTab },
  chamkhach: { component: OutreachTab },
  duyet: { component: ApprovalsTab },
  overview: { component: OverviewTab },
  accounts: { component: AccountsTab },
  ops: { component: OpsTab },
  jobs: { component: JobsTab },
  logs: { component: LogsTab },
  settings: { component: SettingsTab },
  calendar: { component: CalendarTab },
  groupfeed: { component: GroupFeedTab },
  leads: { component: HuntTab },
  "mk-rotate": { component: RotateTab },
  "mk-radar": { component: RadarTab },
  "mk-leads": { component: LeadsTab },
  "mk-bump": { component: BumpTab },
  "mk-groups": { component: GroupsTab },
  "lab-biz": { component: BusinessTab },
  "lab-research": { component: ResearchTab },
  "lab-video": { component: VideoLabTab },
  "jv-brain": { component: BrainTab },
  "jv-chatbot": { component: ChatbotTab },
  "jv-write": { component: WriteTab },
  "jv-skills": { component: SkillsTab },
  "jv-rm": { component: RemarketingTab },
  "jv-hooks": { component: WebhooksTab },
  engage: { component: EngageTab },
  "inbox:message": { component: InboxMessages },
  "inbox:comment": { component: InboxComments },
  "kenh-chat": { embed: KENH_CHAT },
  "dung-video": { embed: { src: "/dung-video/" } },
};
