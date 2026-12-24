export interface Group { id: string; name: string; picture?: string }
export interface HistoryItem { status: string; at: string; group?: string; error?: string; note?: string; text?: string; url?: string }
export interface Campaign {
  id: string; name: string; accountId: string; groups: Group[]; keywords: string[]; comments: string[];
  intervalMin: number; dailyLimit: number; active: boolean; running?: boolean; dryRun?: boolean; autoApprove?: boolean;
  aiMode: boolean; aiPrompt?: string; model?: string; actAs?: string[]; images?: string[]; imageRate?: number;
  reaction?: string; how?: string; history?: HistoryItem[];
}
/** Fields the editor can start from (e.g. keywords picked on the leads page). */
export type CampaignPreset = Partial<Campaign>;
