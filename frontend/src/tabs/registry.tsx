import type { ComponentType } from "react";
import { StudioPage } from "@/studio/App";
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
import { FacebookPage, InstagramPage, TikTokPage, YouTubePage } from "./planner/composer";
import { GroupsTab } from "./marketing/groups";
import { LeadsTab } from "./marketing/leads";
import { RadarTab } from "./marketing/radar";
import { BusinessTab } from "./lab/business";
import { ResearchTab } from "./lab/research";
import { VideoLabTab } from "./lab/video";
import { BrainTab } from "./javis/brain";
import { ChatbotTab } from "./javis/chatbot";
import { RemarketingTab } from "./javis/remarketing";
import { SkillsTab } from "./javis/skills";
import { WebhooksTab } from "./javis/webhooks";
import { WriteTab } from "./javis/write";
import { TryOnTab } from "./javis/tryon";
import { OutreachTab } from "./customer-care";
import { OrchestratorTab } from "./orchestrator";
import { InboxComments, InboxMessages } from "./inbox";
import { ChatHubInboxTab, ChatHubBotTesterTab, ChatHubConnectionsTab, ChatHubCustomersTab, ChatHubStaffTab, ChatHubTagsTemplatesTab, ChatHubDocumentsTab, ChatHubLearningTab, ChatHubReplySettingsTab } from "./chat-hub";
import { TikTokAnalyticsTab } from "./analytics/tiktok";
import { FacebookAnalyticsTab } from "./analytics/facebook";

// Page key -> its React `component`. `keepMounted` pages stay mounted (hidden) once opened, so their state survives tab switches;
// the others mount only while active so their timers stop. Every key in nav.ts must have an entry here.
export interface PageDef { component: ComponentType; keepMounted?: boolean }

export const PAGES: Record<string, PageDef> = {
  agent: { component: AgentTab },
  campaigns: { component: CampaignsTab },
  orchestrator: { component: OrchestratorTab },
  "customer-care": { component: OutreachTab },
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
  "post-facebook": { component: FacebookPage },
  "post-instagram": { component: InstagramPage },
  "post-tiktok": { component: TikTokPage },
  "post-youtube": { component: YouTubePage },
  "mk-radar": { component: RadarTab },
  "mk-leads": { component: LeadsTab },
  "mk-groups": { component: GroupsTab },
  "lab-biz": { component: BusinessTab },
  "lab-research": { component: ResearchTab },
  "lab-video": { component: VideoLabTab },
  "jv-brain": { component: BrainTab },
  "jv-chatbot": { component: ChatbotTab },
  "jv-write": { component: WriteTab },
  "jv-tryon": { component: TryOnTab, keepMounted: true },
  "jv-skills": { component: SkillsTab },
  "jv-rm": { component: RemarketingTab },
  "jv-hooks": { component: WebhooksTab },
  engage: { component: EngageTab },
  "inbox:message": { component: InboxMessages },
  "inbox:comment": { component: InboxComments },
  "chat-hub": { component: ChatHubInboxTab },
  "chat-hub:connections": { component: ChatHubConnectionsTab },
  "chat-hub:reply-settings": { component: ChatHubReplySettingsTab },
  "chat-hub:documents": { component: ChatHubDocumentsTab },
  "chat-hub:learning": { component: ChatHubLearningTab },
  "chat-hub:bot-tester": { component: ChatHubBotTesterTab },
  "chat-hub:customers": { component: ChatHubCustomersTab },
  "chat-hub:tags-templates": { component: ChatHubTagsTemplatesTab },
  "chat-hub:staff": { component: ChatHubStaffTab },
  "an-tiktok": { component: TikTokAnalyticsTab },
  "an-facebook": { component: FacebookAnalyticsTab },
  "video-studio": { component: StudioPage, keepMounted: true },
};
