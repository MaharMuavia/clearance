/**
 * Comma-separated values, as RFC 4180 writes them: CRLF line ends, and a field is quoted
 * when it holds a comma, a quote or a line break. Text that a spreadsheet would run as a
 * formula (it starts with = + - or @) gets a leading apostrophe; numbers are left alone.
 */

export type CsvCell = string | number | boolean | null | undefined;

function cell(value: CsvCell): string {
  if (value === null || value === undefined) return '';
  if (typeof value !== 'string') return String(value);
  const text = /^[=+\-@]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function toCsv(header: readonly string[], rows: ReadonlyArray<readonly CsvCell[]>): string {
  return [header, ...rows].map((row) => `${row.map(cell).join(',')}\r\n`).join('');
}
