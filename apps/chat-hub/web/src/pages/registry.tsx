// Single list of pages: the menu and the page host both read from here, so adding a page = adding one entry.
import type { ComponentType } from "react";
import type { Viewer } from "@/lib/types";
import { InboxPage } from "./inbox";
import { ConnectionsPage } from "./connections";
import { DocumentsPage } from "./documents";
import { LearningPage } from "./learning";
import { ReplySettingsPage } from "./reply-settings";
import { BotTesterPage } from "./bot-tester";
import { StaffPage } from "./staff";
import { CustomersPage } from "./customers";
import { TagsTemplatesPage } from "./tags-templates";

export type NavGroup = "main" | "brain" | "manage";

export interface PageDefinition {
  id: string;
  icon: string;
  label: string;
  group: NavGroup;
  ownerOnly: boolean;
  /** Stay mounted (just hidden) while another page is open, to keep local state such as the selected chat. */
  keepMounted: boolean;
  component: ComponentType;
}

/** Heading shown above a menu group; an empty title draws a divider instead. */
export const NAV_GROUP_TITLES: Record<NavGroup, string> = { main: "", brain: "🧠 Bộ não của bot", manage: "" };
export const NAV_GROUP_ORDER: NavGroup[] = ["main", "brain", "manage"];

export const DEFAULT_PAGE_ID = "inbox";

export const PAGES: PageDefinition[] = [
  { id: "inbox", icon: "💬", label: "Hộp thư", group: "main", ownerOnly: false, keepMounted: true, component: InboxPage },
  { id: "connections", icon: "🔌", label: "Kết nối", group: "main", ownerOnly: true, keepMounted: true, component: ConnectionsPage },
  { id: "documents", icon: "📚", label: "Tài liệu", group: "brain", ownerOnly: true, keepMounted: false, component: DocumentsPage },
  { id: "learning", icon: "🎓", label: "Bot tự học", group: "brain", ownerOnly: true, keepMounted: false, component: LearningPage },
  { id: "reply-settings", icon: "⚙️", label: "Cách trả lời", group: "brain", ownerOnly: true, keepMounted: false, component: ReplySettingsPage },
  { id: "bot-tester", icon: "🧪", label: "Thử bot", group: "manage", ownerOnly: true, keepMounted: false, component: BotTesterPage },
  { id: "staff", icon: "👥", label: "Nhân viên", group: "manage", ownerOnly: true, keepMounted: false, component: StaffPage },
  { id: "customers", icon: "👤", label: "Khách hàng", group: "manage", ownerOnly: true, keepMounted: false, component: CustomersPage },
  { id: "tags-templates", icon: "🏷️", label: "Thẻ & câu mẫu", group: "manage", ownerOnly: true, keepMounted: false, component: TagsTemplatesPage },
];

export const isStaff = (viewer: Viewer) => viewer.vai === "nv";
export const pagesFor = (viewer: Viewer) => PAGES.filter((page) => !page.ownerOnly || !isStaff(viewer));
export const isKnownPage = (id: string | null): id is string => PAGES.some((page) => page.id === id);
