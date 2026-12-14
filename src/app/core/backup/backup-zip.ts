/** One ZIP with every data file, laid out as the original app makes and restores it. */
import type { FolderFiles } from '../database/database.service';

export async function buildBackupZip(files: FolderFiles, createdAt: string): Promise<ArrayBuffer> {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  for (const file of files.csv) zip.file(`csv/${file.name}`, file.text);
  // template and numbering settings; a restore applies only what is here
  zip.file('app-settings.json', JSON.stringify({
    app: 'invoice-app', createdAt, templates: files.settings?.['templates'], numbering: files.settings?.['numbering'],
  }, null, 2));
  for (const image of files.images) zip.file(`images/${image.name}`, image.bytes);
  zip.file('README.txt', 'Backup of your invoice data.\r\nUse Backup & Restore in the app to restore this ZIP.\r\nThe csv folder holds customers, items, seller, bank, terms, invoices and payments.\r\n');
  return zip.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE' });
}

export function backupFileName(extension: string, prefix = 'invoice-backup', now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${prefix}-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}.${extension}`;
}
