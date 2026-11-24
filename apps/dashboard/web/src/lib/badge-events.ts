export const REFRESH_EVENT = "cc:refresh-badges";

/** Ask the sidebar (badge counts, pending approvals) to re-read now instead of waiting for the next poll. */
export const refreshBadges = () => window.dispatchEvent(new Event(REFRESH_EVENT));
