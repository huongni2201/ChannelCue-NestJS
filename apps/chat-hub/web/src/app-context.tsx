import { createContext, useContext } from "react";
import type { AppStatus, CannedReply, CustomerTag, Staff, Viewer } from "@/lib/types";
import type { Draft, DraftFlagKey, DraftTextKey } from "@/lib/draft";

export interface AppContextValue {
  status: AppStatus;
  staff: Staff[];
  tags: CustomerTag[];
  templates: CannedReply[];
  viewer: Viewer;
  /** Increments on every background refresh so pages can reload their own data. */
  tick: number;
  reloadStatus: (resetForm?: boolean) => Promise<AppStatus>;

  /** Unsaved settings form shared by the Connections and Reply settings pages. */
  draft: Draft | null;
  setField: <K extends keyof Draft>(key: K, value: Draft[K]) => void;
  textField: (key: DraftTextKey) => { value: string; onChange: (event: { target: { value: string } }) => void };
  flagField: (key: DraftFlagKey) => { checked: boolean; onChange: (event: { target: { checked: boolean } }) => void };
  saveConfig: () => Promise<void>;
  setBotEnabled: (enabled: boolean) => Promise<void>;

  selectedConversation: string | null;
  selectConversation: (key: string | null) => void;
  /** Select a conversation and switch to the inbox page. */
  openConversation: (key: string) => void;
  bell: { enabled: boolean; toggle: () => void };
}

export const AppContext = createContext<AppContextValue | null>(null);
export const useApp = () => useContext(AppContext)!;
