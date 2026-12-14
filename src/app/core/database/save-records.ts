import { appendToLog, changeRows } from './edit-log';
import { WritableFolder, writeText } from './writable-folder';

interface RecordFile<T extends object> {
  file: string;
  kind: string; // as written in the edit log
  /** An older data folder may not have the file yet: it is then made. */
  optional?: boolean;
  parse(text: string): T[];
  write(list: T[]): string;
  risk(text: string): string;
  key(record: T): string;
  label(record: T): string;
}

/**
 * Reads the file afresh, applies the change and writes it back, so that edits made
 * meanwhile by someone else (the old app, a spreadsheet) are not overwritten.
 */
export async function saveRecords<T extends object>(folder: WritableFolder, spec: RecordFile<T>, change: (current: T[]) => T[]): Promise<T[]> {
  let text = '';
  try {
    text = await (await (await folder.getFileHandle(spec.file)).getFile()).text();
  } catch (error) {
    if (!spec.optional || (error as Error).name !== 'NotFoundError') throw error;
  }
  const risk = spec.risk(text);
  if (risk) throw new Error(`Not saved. Rewriting ${spec.file} would lose data: ${risk}. Correct the file first.`);
  const before = spec.parse(text);
  const after = change(before);
  await writeText(folder, spec.file, spec.write(after));
  try {
    await appendToLog(folder, changeRows(spec.kind, before, after, spec.key, spec.label));
  } catch (error) {
    console.warn('Could not write the edit log.', error); // never undoes a save that worked
  }
  return after;
}
