// Một cách ghi ngày giờ cho mọi màn: 09:05 30/12/2026.
type When = string | number | null | undefined;

const pad = (n: number) => String(n).padStart(2, "0");
const show = (at: When, text: (d: Date) => string) => {
  const d = at ? new Date(at) : null;
  return d && Number.isFinite(d.getTime()) ? text(d) : "—";
};
const time = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const day = (d: Date) => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;

/** 09:05 */
export const timeOfDay = (at: When) => show(at, time);
/** 30/12 */
export const shortDate = (at: When) => show(at, day);
/** 30/12/2026 */
export const fullDate = (at: When) => show(at, (d) => `${day(d)}/${d.getFullYear()}`);
/** 09:05 30/12 */
export const shortDateTime = (at: When) => show(at, (d) => `${time(d)} ${day(d)}`);
/** 09:05 30/12/2026 */
export const dateTime = (at: When) => show(at, (d) => `${time(d)} ${day(d)}/${d.getFullYear()}`);
