export const REFRESH_EVENT = "cc:refresh-badges";

/** Ask the sidebar (badge counts, pending approvals) to re-read now instead of waiting for the next poll. */
export const refreshBadges = () => window.dispatchEvent(new Event(REFRESH_EVENT));

export const PROFILE_EVENT = "cc:profile-changed";

/** Hồ sơ doanh nghiệp vừa lưu hoặc xoá; dòng nhắc hồ sơ trống đọc lại. */
export const profileChanged = () => window.dispatchEvent(new Event(PROFILE_EVENT));

export const CARE_EVENT = "cc:care-changed";

/** The care mode (who answers customers) was switched; pages that depend on it should reload. */
export const careChanged = () => window.dispatchEvent(new Event(CARE_EVENT));
