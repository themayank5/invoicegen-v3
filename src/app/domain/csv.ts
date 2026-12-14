/** CSV reading and writing, with the same rules as the original app. */

// any apostrophes, then a formula character
const FORMULA_START = /^'*[=+\-@\t\r]/;

/** Adds an apostrophe so a spreadsheet does not run the value as a formula. Plain numbers are left alone. */
export function csvSafeText(value: unknown): string {
  const text = String(value ?? '');
  if (/^[+-]?\d+(\.\d+)?$/.test(text)) return text;
  return FORMULA_START.test(text) ? `'${text}` : text;
}

/** Exact opposite of csvSafeText: removes the one apostrophe it added. */
export const csvUnguard = (text: string): string => (/^'+[=+\-@\t\r]/.test(text) ? text.slice(1) : text);

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let quoteClosed = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (inQuotes) {
      if (char === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (char === '"') {
        inQuotes = false;
        quoteClosed = true;
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"' && !field.trim() && !quoteClosed) {
      field = '';
      inQuotes = true;
    } else if (char === ',' || char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i++;
      row.push(csvUnguard(field.trim()));
      field = '';
      quoteClosed = false;
      if (char !== ',') {
        if (row.some((value) => value)) rows.push(row);
        row = [];
      }
    } else if (quoteClosed && !/\s/.test(char)) {
      throw new Error('Unexpected character after a quoted CSV value.');
    } else {
      field += char;
    }
  }

  if (inQuotes) throw new Error('The CSV file contains an unclosed quoted value.');
  row.push(csvUnguard(field.trim()));
  if (row.some((value) => value)) rows.push(row);
  return rows;
}

/** Header line, then one quoted line per row. Starts with a byte order mark so Excel reads Hindi correctly. */
export function toCsv(headers: readonly string[], rows: readonly unknown[][]): string {
  const quote = (value: unknown) => `"${csvSafeText(value).replace(/"/g, '""')}"`;
  const body = rows.map((row) => row.map(quote).join(',')).join('\r\n');
  return `\uFEFF${headers.join(',')}\r\n${body}${rows.length ? '\r\n' : ''}`;
}

const headerKey = (value: string) => value.replace(/^\uFEFF/, '').toLowerCase().replace(/[^a-z0-9]/g, '');

export interface CsvTable {
  headers: string[];
  rows: string[][];
  /** Position of the first column matching any of the names, or -1. */
  column(...names: string[]): number;
}

export function readTable(text: string): CsvTable {
  const all = parseCsv(text.replace(/^\uFEFF/, ''));
  const headers = (all[0] ?? []).map(headerKey);
  return {
    headers,
    rows: all.slice(1).filter((row) => row.some((value) => value.trim())),
    column: (...names) => headers.findIndex((header) => names.includes(header)),
  };
}

/** Turns a row into an object using a { field: column position } map. Missing columns read as ''. */
export function pick<K extends string>(row: string[], columns: Record<K, number>): Record<K, string> {
  return Object.fromEntries(
    Object.entries<number>(columns).map(([key, index]) => [key, index < 0 ? '' : String(row[index] ?? '').trim()]),
  ) as Record<K, string>;
}
