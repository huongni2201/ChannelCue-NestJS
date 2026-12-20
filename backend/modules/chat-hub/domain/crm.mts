export const CRM_STAGES = ["new", "qualified", "proposal", "won", "lost"] as const;
export type CrmStage = typeof CRM_STAGES[number];
export function isCrmStage(value: unknown): value is CrmStage {
  return typeof value === "string" && CRM_STAGES.some(stage => stage === value);
}
export function parseCrmChange(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.key !== "string" || !raw.key || raw.key.length > 512 || !isCrmStage(raw.stage)
    || typeof raw.note !== "string" || raw.note.length > 2000) return null;
  return { key: raw.key, stage: raw.stage, note: raw.note.trim() };
}
