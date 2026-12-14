/** app-settings.json: settings kept in the data folder, shared with the original app. */
import { WritableFolder, writeText } from './writable-folder';

export const SETTINGS_FILE = 'app-settings.json';
export type Settings = Record<string, unknown>;

export function parseSettings(text: string | null): Settings | null {
  try {
    const data: unknown = JSON.parse(text ?? '');
    return data && typeof data === 'object' && !Array.isArray(data) ? (data as Settings) : null;
  } catch {
    return null;
  }
}

/** Changes only what is given; an object (backup) is merged field by field, so nothing the original wrote is lost. */
export function mergeSettings(current: Settings | null, patch: Settings, now: string): Settings {
  const next: Settings = { app: 'invoice-app', version: 1, ...current };
  for (const [key, value] of Object.entries(patch)) {
    next[key] = value && typeof value === 'object' ? { ...(next[key] as object | undefined), ...value } : value;
  }
  next['savedAt'] = now;
  return next;
}

export async function saveSettings(folder: WritableFolder, patch: Settings, now: string): Promise<Settings> {
  let text: string | null = null;
  try {
    text = await (await (await folder.getFileHandle(SETTINGS_FILE)).getFile()).text();
  } catch (error) {
    if ((error as Error).name !== 'NotFoundError') throw error;
  }
  const current = parseSettings(text);
  // a file that cannot be understood is left alone, not replaced
  if (text?.trim() && !current) throw new Error(`${SETTINGS_FILE} is damaged, so it was not changed.`);
  const next = mergeSettings(current, patch, now);
  await writeText(folder, SETTINGS_FILE, JSON.stringify(next, null, 2));
  return next;
}
