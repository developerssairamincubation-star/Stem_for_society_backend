/**
 * CSV for the admin exports. Opens straight in Excel and Google Sheets.
 *
 * - A UTF-8 byte order mark goes first, so Excel shows ₹ and non-English names
 *   correctly instead of guessing an old code page.
 * - Every cell is quoted and inner quotes doubled (RFC 4180), so commas and line
 *   breaks inside a message or address stay in one cell.
 * - A cell that starts with = + - @ (or a tab/carriage return) is prefixed with
 *   an apostrophe. Otherwise a value typed into a public form, such as
 *   "=HYPERLINK(...)", would run as a formula when an admin opens the file.
 */

export type CsvValue = string | number | boolean | Date | null | undefined;

export interface CsvColumn<T> {
  header: string;
  value: (row: T) => CsvValue;
}

const FORMULA_START = /^[=+\-@\t\r]/;

function formatValue(value: CsvValue): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? "" : value.toISOString();
  }
  return String(value);
}

export function csvCell(value: CsvValue): string {
  let text = formatValue(value);
  // Numbers are written as numbers; only text can carry a formula.
  if (typeof value === "string" && FORMULA_START.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

export function toCsv<T>(rows: T[], columns: CsvColumn<T>[]): string {
  const lines = [columns.map((c) => csvCell(c.header)).join(",")];
  for (const row of rows) {
    lines.push(columns.map((c) => csvCell(c.value(row))).join(","));
  }
  return "\uFEFF" + lines.join("\r\n") + "\r\n";
}

/** "students-2026-12-30.csv": the dataset and the date in India. */
export function exportFileName(dataset: string, now = new Date()): string {
  const day = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  return `${dataset}-${day}.csv`;
}
