/** Một tin chỉ một đường được gửi tại một thời điểm (người bấm, AI tự gửi, luật từ khóa). */
const sending = new Set<string>();

export function claimSend(itemId: string): (() => void) | null {
  if (sending.has(itemId)) return null;
  sending.add(itemId);
  return () => { sending.delete(itemId); };
}
