/** Pictures are stored once as files in the images folder; the CSV keeps "asset:<fingerprint>.<ext>". */
const EXTENSIONS: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/svg+xml': 'svg' };

/** The part of the folder handle that storing a picture needs. */
export interface PictureFolder {
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<{
    getFileHandle(name: string, options?: { create?: boolean }): Promise<{
      createWritable(): Promise<{ write(data: Uint8Array<ArrayBuffer>): Promise<void>; close(): Promise<void>; abort(): Promise<void> }>;
    }>;
  }>;
}

/** Returns the reference, or the value unchanged when it is not a new picture or cannot be stored (it then stays in the CSV). */
export async function storePicture(folder: PictureFolder, value: string | null): Promise<string | null> {
  const match = /^data:(image\/[a-z0-9.+-]+);base64,(.*)$/is.exec(value ?? '');
  const extension = match && EXTENSIONS[match[1].toLowerCase()];
  if (!match || !extension) return value;
  try {
    const bytes = Uint8Array.from(atob(match[2]), (c) => c.charCodeAt(0));
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    const name = `${[...digest.slice(0, 8)].map((b) => b.toString(16).padStart(2, '0')).join('')}.${extension}`;
    const images = await folder.getDirectoryHandle('images', { create: true });
    try {
      await images.getFileHandle(name); // the name is the fingerprint: it is already there
    } catch {
      const writable = await (await images.getFileHandle(name, { create: true })).createWritable();
      try {
        await writable.write(bytes);
        await writable.close();
      } catch (error) {
        await writable.abort().catch(() => undefined);
        throw error;
      }
    }
    return `asset:${name}`;
  } catch (error) {
    console.warn('Could not store the picture as a file; it stays inside the data.', error);
    return value;
  }
}
