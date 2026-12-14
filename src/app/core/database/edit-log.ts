/**
 * Edit log required by Rule 56 of the CGST Rules: one row in audit-log.csv for every
 * record added, edited or deleted. Rows are only ever added.
 */
import { WritableFolder, writeText } from './writable-folder';

const FILE = 'audit-log.csv';
const HEADER = '\uFEFFtime,record_type,action,record,what_changed,old_value,new_value\r\n';

const short = (value: unknown): string => {
  if (value === null || value === undefined) return '';
  const text = typeof value === 'object' ? JSON.stringify(value) : String(value);
  return text.length > 120 ? `${text.slice(0, 117)}...` : text;
};

const cell = (value: string): string => {
  const text = value.replace(/\r?\n/g, ' ');
  const safe = /^[=+\-@]/.test(text) ? `'${text}` : text;
  return /[",]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/** Pictures and whole documents are not written into the log, as in the original. */
const SKIP = ['logo', 'sig', 'snapshot', 'created'];

export function changeRows<T extends object>(
  type: string, before: readonly T[], after: readonly T[], keyOf: (r: T) => string, labelOf: (r: T) => string,
): string[][] {
  const old = new Map(before.map((r) => [keyOf(r), r]));
  const now = new Map(after.map((r) => [keyOf(r), r]));
  const fields = [...new Set([...before, ...after].flatMap((r) => Object.keys(r)))].filter((f) => !SKIP.includes(f)) as (keyof T)[];
  const rows: string[][] = [];
  old.forEach((record, key) => {
    const next = now.get(key);
    if (!next) {
      rows.push([type, 'Deleted', labelOf(record), '', '', '']);
      return;
    }
    for (const field of fields) {
      const a = short(record[field]), b = short(next[field]);
      if (a !== b) rows.push([type, 'Edited', labelOf(next), String(field), a, b]);
    }
  });
  now.forEach((record, key) => {
    if (!old.has(key)) rows.push([type, 'Added', labelOf(record), '', '', '']);
  });
  return rows;
}

export async function appendToLog(folder: WritableFolder, rows: string[][], time = new Date().toISOString()): Promise<void> {
  if (!rows.length) return;
  const handle = await folder.getFileHandle(FILE, { create: true });
  let text = await (await handle.getFile()).text();
  text = text.trim() ? `\uFEFF${text.replace(/^\uFEFF/, '')}` : HEADER;
  if (!text.endsWith('\n')) text += '\r\n';
  const body = rows.map((row) => [time, ...row.map((value) => cell(short(value)))].join(',')).join('\r\n');
  await writeText(folder, FILE, `${text}${body}\r\n`);
}
