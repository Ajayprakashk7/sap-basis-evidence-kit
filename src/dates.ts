/** SAP date/time parsing: DD.MM.YYYY, YYYYMMDD, YYYY-MM-DD, DD/MM/YYYY,
 * DD-MM-YYYY, with optional HH:MM:SS / HH:MM / HHMMSS time. All UTC-based
 * so age arithmetic is deterministic across consultant laptops. */

export function parseSapDate(value: string | undefined, timeValue?: string): Date | null {
  if (!value) return null;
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
  } else if ((match = v.match(/^(\d{1,2})[.\/-](\d{1,2})[.\/-](\d{4})(?:[ T](.+))?$/))) {
    d = +match[1]; m = +match[2]; y = +match[3]; rest = match[4] ?? "";
  } else {
    const parsed = new Date(v);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  const timeStr = (timeValue?.trim() || rest || "").trim();
  let hh = 0, mm = 0, ss = 0;
  if (timeStr) {
    const tm = timeStr.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?/) ?? timeStr.match(/^(\d{2})(\d{2})(\d{2})?$/);
    if (tm) { hh = +tm[1]; mm = +tm[2]; ss = +(tm[3] ?? 0); }
  }
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const date = new Date(Date.UTC(y, m - 1, d, hh, mm, ss));
  if (date.getUTCDate() !== d || date.getUTCMonth() !== m - 1) return null;
  return date;
}

export function ageHours(from: Date, reference: Date): number {
  return (reference.getTime() - from.getTime()) / 3_600_000;
}

export function ageDays(from: Date, reference: Date): number {
  return ageHours(from, reference) / 24;
}

export function fmtDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}
