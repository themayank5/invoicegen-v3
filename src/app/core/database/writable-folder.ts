/** The part of the browser's folder handle that saving needs. */
export interface WritableFolder {
  getFileHandle(name: string, options?: { create?: boolean }): Promise<{
    getFile(): Promise<{ text(): Promise<string> }>;
    createWritable(): Promise<{ write(data: string): Promise<void>; close(): Promise<void>; abort(): Promise<void> }>;
  }>;
}

/** The browser replaces the file only on close, so a failed write leaves the old file as it was. */
export async function writeText(folder: WritableFolder, name: string, text: string): Promise<void> {
  const writable = await (await folder.getFileHandle(name, { create: true })).createWritable();
  try {
    await writable.write(text);
    await writable.close();
  } catch (error) {
    await writable.abort().catch(() => undefined);
    throw new Error(`Could not update ${name}: ${(error as Error).message}`);
  }
}
