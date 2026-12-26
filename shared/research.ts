// Contract of the Video Studio market research between the page and the server.
export const RESEARCH_DIRECTIONS = ["top", "trend", "document"] as const;
export type ResearchDirection = (typeof RESEARCH_DIRECTIONS)[number];

export interface ResearchVideo {
  id: string;
  platform: string;
  title: string;
  channel: string;
  link: string;
  date: number | null;
  views: number | null;
  viewsPerHour: number | null;
  likes: number | null;
  comments: number;
  seconds: number | null;
  image: string;
}
