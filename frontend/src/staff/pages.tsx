// Single list of staff-page pages: the menu and the page host both read from here.
import type { ComponentType } from "react";
import { BotTesterPage } from "@/tabs/chat-hub/bot-tester";
import { ConnectionsPage } from "@/tabs/chat-hub/connections";
import { CustomersPage } from "@/tabs/chat-hub/customers";
import { DocumentsPage } from "@/tabs/chat-hub/documents";
import { InboxPage } from "@/tabs/chat-hub/inbox";
import { LearningPage } from "@/tabs/chat-hub/learning";
import { ReplySettingsPage } from "@/tabs/chat-hub/reply-settings";
import { StaffPage } from "@/tabs/chat-hub/staff";
import { TagsTemplatesPage } from "@/tabs/chat-hub/tags-templates";

export type NavGroup = "main" | "brain" | "manage";

export interface PageDefinition {
  id: string; icon: string; label: string; group: NavGroup;
  /** Stay mounted (just hidden) while another page is open, to keep local state. */
  keepMounted: boolean;
  component: ComponentType;
}

/** Heading shown above a menu group; an empty title draws a divider instead. */
export const NAV_GROUP_TITLES: Record<NavGroup, string> = { main: "", brain: "🧠 Bộ não của bot", manage: "" };
export const NAV_GROUP_ORDER: NavGroup[] = ["main", "brain", "manage"];
export const DEFAULT_PAGE_ID = "inbox";

const FullHeightInbox = () => <InboxPage className="h-screen min-h-0 rounded-none border-0 max-md:h-[calc(100vh-62px)]" />;

export const PAGES: PageDefinition[] = [
  { id: "inbox", icon: "💬", label: "Hộp thư", group: "main", keepMounted: true, component: FullHeightInbox },
  { id: "connections", icon: "🔌", label: "Kết nối", group: "main", keepMounted: true, component: ConnectionsPage },
  { id: "documents", icon: "📚", label: "Tài liệu", group: "brain", keepMounted: false, component: DocumentsPage },
  { id: "learning", icon: "🎓", label: "Bot tự học", group: "brain", keepMounted: false, component: LearningPage },
  { id: "reply-settings", icon: "⚙️", label: "Cách trả lời", group: "brain", keepMounted: false, component: ReplySettingsPage },
  { id: "bot-tester", icon: "🧪", label: "Thử bot", group: "manage", keepMounted: false, component: BotTesterPage },
  { id: "staff", icon: "👥", label: "Nhân viên", group: "manage", keepMounted: false, component: StaffPage },
  { id: "customers", icon: "👤", label: "Khách hàng", group: "manage", keepMounted: false, component: CustomersPage },
  { id: "tags-templates", icon: "🏷️", label: "Thẻ & câu mẫu", group: "manage", keepMounted: false, component: TagsTemplatesPage },
];

export const isKnownPage = (id: string | null): id is string => PAGES.some((page) => page.id === id);
