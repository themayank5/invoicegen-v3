/** Looking at a chosen folder before it is connected. */

/** The six files every data folder has. */
export const DATA_FILES = ['customers', 'items', 'seller', 'bank', 'terms', 'invoices'] as const;

/** The part of the folder handle that looking needs. */
export interface Folder {
  name: string;
  getFileHandle(name: string): Promise<{ getFile(): Promise<{ text(): Promise<string> }> }>;
  values?(): AsyncIterable<{ kind: string; name: string }>;
}

async function textOf(folder: Folder, name: string): Promise<string | null> {
  try {
    return await (await (await folder.getFileHandle(name)).getFile()).text();
  } catch (error) {
    if ((error as Error).name === 'NotFoundError') return null;
    throw error;
  }
}

/** The downloadable sample folder is known by its README.txt. */
export const isSampleReadme = (text: string | null): boolean => /^﻿?\s*InvoiceGen sample data/.test(text ?? '');

export async function isSampleFolder(folder: Folder): Promise<boolean> {
  try {
    return isSampleReadme(await textOf(folder, 'README.txt'));
  } catch {
    return false;
  }
}

export async function missingFiles(folder: Folder): Promise<(typeof DATA_FILES)[number][]> {
  const missing: (typeof DATA_FILES)[number][] = [];
  for (const kind of DATA_FILES) {
    if ((await textOf(folder, `${kind}.csv`)) === null) missing.push(kind);
  }
  return missing;
}

/** `complete`: all six files are there. `records`: at least one of them has a row. */
export async function folderState(folder: Folder): Promise<{ complete: boolean; records: boolean }> {
  let found = 0;
  let records = false;
  for (const kind of DATA_FILES) {
    const text = await textOf(folder, `${kind}.csv`);
    if (text === null) continue;
    found++;
    if (text.split('\n').filter((line) => line.trim()).length > 1) records = true;
  }
  return { complete: found === DATA_FILES.length, records };
}

/**
 * Unzipping on Windows often gives a folder inside a folder: when the chosen one has no records
 * but exactly one folder inside it does, that one is meant.
 */
export async function innerDataFolder<F extends Folder>(folder: F): Promise<F | null> {
  if (typeof folder.values !== 'function' || (await folderState(folder)).records) return null;
  const matches: F[] = [];
  for await (const entry of folder.values()) {
    if (entry.kind !== 'directory') continue;
    const state = await folderState(entry as unknown as F);
    if (state.complete && state.records) matches.push(entry as unknown as F);
  }
  return matches.length === 1 ? matches[0] : null;
}
