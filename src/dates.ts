/** Parse documented unambiguous SAP dates and ISO timestamps.
 * Offset-free date/time values are UTC by explicit convention; ISO offsets
 * are honored. A malformed supplied time is never treated as midnight. */
export function parseSapDate(value: string | undefined, timeValue?: string): Date | null {
  if (typeof value !== "string") return null;
  const v = value.trim();
  if (!v || v === "00000000" || v === "00.00.0000") return null;
  let y: number, m: number, d: number;
  let rest = "";
  let match: RegExpMatchArray | null;
  if ((match = v.match(/^(\d{4})(\d{2})(\d{2})(?:[ T]?(\d{2})(\d{2})(\d{2})?)?$/))) {
    y = +match[1]; m = +match[2]; d = +match[3];
    if (match[4]) rest = `${match[4]}:${match[5]}:${match[6] ?? "00"}`;
  } else if ((match = v.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](.+))?$/))) {
    y = +match[1]; m = +match[2]; d = +match[3]; rest = match[4] ?? "";
  } else if ((match = v.match(/^(\d{1,2})([.\/-])(\d{1,2})\2(\d{4})(?:[ T](.+))?$/))) {
    d = +match[1]; m = +match[3]; y = +match[4]; rest = match[5] ?? "";
  } else return null;
  if (y < 1000 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  if (timeValue !== undefined && typeof timeValue !== "string") return null;
  if (timeValue?.trim() && rest) return null;
  const time = (timeValue?.trim() || rest).trim();
  let hh = 0, mm = 0, ss = 0, ms = 0, offset = 0;
  if (time) {
    const tm = time.match(/^(\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:\d{2})?$/) ??
      time.match(/^(\d{2})(\d{2})(\d{2})?$/);
    if (!tm) return null;
    hh = +tm[1]; mm = +tm[2]; ss = +(tm[3] ?? 0);
    ms = tm[4] ? Number(tm[4].padEnd(3, "0")) : 0;
    if (tm[5] && tm[5] !== "Z") {
      const zoneH = +tm[5].slice(1, 3), zoneM = +tm[5].slice(4, 6);
      if (zoneH > 14 || zoneM > 59 || (zoneH === 14 && zoneM !== 0)) return null;
      offset = (tm[5][0] === "+" ? 1 : -1) * (zoneH * 60 + zoneM);
    }
  }
  if (hh > 23 || mm > 59 || ss > 59) return null;
  const date = new Date(Date.UTC(y, m - 1, d, hh, mm, ss, ms));
  if (date.getUTCDate() !== d || date.getUTCMonth() !== m - 1 || date.getUTCFullYear() !== y) return null;
  return new Date(date.getTime() - offset * 60_000);
}
export function ageHours(from: Date, reference: Date): number {
  return (reference.getTime() - from.getTime()) / 3_600_000;
}
export function ageDays(from: Date, reference: Date): number { return ageHours(from, reference) / 24; }
export function fmtDate(d: Date): string { return d.toISOString().slice(0, 10); }
