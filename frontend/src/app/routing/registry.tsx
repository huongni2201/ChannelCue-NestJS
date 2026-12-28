import type { ComponentType } from "react";
import { StudioPage } from "@/features/video-studio/studio-page";
import { AgentTab } from "@/features/agent/index";
import { CampaignsTab } from "@/features/campaigns";
import { EngageTab } from "@/features/engage/index";
import { AccountsTab } from "@/features/system/accounts";
import { JobsTab } from "@/features/system/jobs";
import { LogsTab } from "@/features/system/logs";
import { OpsTab } from "@/features/system/ops";
import { AlertsTab } from "@/features/system/alerts";
import { AiUsageTab } from "@/features/system/ai-usage";
import { OverviewTab } from "@/features/system/overview";
import { SettingsTab } from "@/features/system/settings";
import { ApprovalsTab } from "@/features/approvals/index";
import { IdeasTab } from "@/features/ideas";
import { ContentReviewTab } from "@/features/content-review";
import { CalendarTab } from "@/features/planner/calendar";
import { GroupFeedTab } from "@/features/planner/groupfeed";
import { HuntTab } from "@/features/planner/leads";
import { FacebookPage, InstagramPage, TikTokPage, YouTubePage } from "@/features/planner/composer";
import { GroupsTab } from "@/features/marketing/groups";
import { LeadsTab } from "@/features/marketing/leads";
import { RadarTab } from "@/features/marketing/radar";
import { BrainTab } from "@/features/javis/brain";
import { ChatbotTab } from "@/features/javis/chatbot";
import { RemarketingTab } from "@/features/javis/remarketing";
import { WebhooksTab } from "@/features/javis/webhooks";
import { WriteTab } from "@/features/javis/write";
import { TryOnTab } from "@/features/javis/tryon";
import { OutreachTab } from "@/features/customer-care";
import { OrchestratorTab } from "@/features/orchestrator/index";
import { InboxComments, InboxMessages } from "@/features/social-inbox/index";
import { BusinessProfileTab, ChatHubInboxTab, ChatHubBotTesterTab, ChatHubConnectionsTab, ChatHubCustomersTab, ChatHubStaffTab, ChatHubTagsTemplatesTab, ChatHubDocumentsTab, ChatHubLearningTab, ChatHubReplySettingsTab } from "@/features/chat-hub";
import { TikTokAnalyticsTab } from "@/features/analytics/tiktok";
import { FacebookAnalyticsTab } from "@/features/analytics/facebook";
import { InspectorComparePage } from "@/features/ai-inspector/compare-page";
import { InspectorHistoryPage } from "@/features/ai-inspector/history";
import { InspectorPlaygroundPage } from "@/features/ai-inspector/playground";
import { InspectorTestsPage } from "@/features/ai-inspector/tests-page";
import { InspectorVersionsPage } from "@/features/ai-inspector/versions";
import { InspectorSettingsPage } from "@/features/ai-inspector/settings";

// Page key -> its React `component`. `keepMounted` pages stay mounted (hidden) once opened, so their state survives tab switches;
// the others mount only while active so their timers stop. Every key in nav.ts must have an entry here.
interface PageDef { component: ComponentType; keepMounted?: boolean }

export const PAGES: Record<string, PageDef> = {
  agent: { component: AgentTab },
  campaigns: { component: CampaignsTab },
  orchestrator: { component: OrchestratorTab },
  "customer-care": { component: OutreachTab },
  approvals: { component: ApprovalsTab },
  overview: { component: OverviewTab },
  alerts: { component: AlertsTab },
  "ai-usage": { component: AiUsageTab },
  "ai-inspector": { component: InspectorHistoryPage },
  "ai-inspector:playground": { component: InspectorPlaygroundPage },
  "ai-inspector:compare": { component: InspectorComparePage },
  "ai-inspector:versions": { component: InspectorVersionsPage },
  "ai-inspector:tests": { component: InspectorTestsPage },
  "ai-inspector:settings": { component: InspectorSettingsPage },
  "business-profile": { component: BusinessProfileTab },
  accounts: { component: AccountsTab },
  ops: { component: OpsTab },
  jobs: { component: JobsTab },
  logs: { component: LogsTab },
  settings: { component: SettingsTab },
  calendar: { component: CalendarTab },
  ideas: { component: IdeasTab },
  "content-review": { component: ContentReviewTab },
  groupfeed: { component: GroupFeedTab },
  leads: { component: HuntTab },
  "post-facebook": { component: FacebookPage },
  "post-instagram": { component: InstagramPage },
  "post-tiktok": { component: TikTokPage },
  "post-youtube": { component: YouTubePage },
  "mk-radar": { component: RadarTab },
  "mk-leads": { component: LeadsTab },
  "mk-groups": { component: GroupsTab },
  "lab-biz": { component: BusinessProfileTab },
  "jv-brain": { component: BrainTab },
  "jv-chatbot": { component: ChatbotTab },
  "jv-write": { component: WriteTab },
  "jv-tryon": { component: TryOnTab, keepMounted: true },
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
