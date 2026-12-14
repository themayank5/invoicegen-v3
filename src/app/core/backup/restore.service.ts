import { Injectable, inject } from '@angular/core';
import type JSZip from 'jszip';
import { parseCustomers } from '../../domain/customers';
import { loadDraft, taxModeOf } from '../../domain/draft';
import { parseExpenses } from '../../domain/expenses';
import { isoDate } from '../../domain/format';
import { readTemplates } from '../../domain/invoice-style';
import { InvoiceRecord, parseInvoices } from '../../domain/invoices';
import { parseItems } from '../../domain/items';
import { financialYearLabel, parseNumber } from '../../domain/numbering';
import { parsePayments } from '../../domain/payments';
import { readProfileImport } from '../../domain/profile-rules';
import { parsePurchases, parseSuppliers, parseSupplies } from '../../domain/purchases';
import { askBackupPassword } from '../../shared/backup-password';
import { downloadBlob } from '../../shared/download';
import { DatabaseService } from '../database/database.service';
import { appendToLog } from '../database/edit-log';
import { WritableFolder } from '../database/writable-folder';
import { DraftStore } from '../draft.service';
import { decryptBackup } from './backup-crypto';
import { dateTime } from './backup-meta';
import { Backup } from './backup.service';

export type Status = (message: string, type?: '' | 'text-danger' | 'text-success') => void;

/** The six files every data folder has: restored all together or not at all. */
const KINDS = ['customers', 'items', 'seller', 'bank', 'terms', 'invoices'] as const;
type Kind = (typeof KINDS)[number];
/** Restored one by one when the backup has them (an older backup does not: the current file is kept). */
const EXTRAS = [
  ['payments', parsePayments], ['suppliers', parseSuppliers], ['purchases', parsePurchases], ['supplies', parseSupplies], ['expenses', parseExpenses],
] as const;

const looksLocked = async (file: Blob) => {
  const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  return head.length === 4 && [0x49, 0x47, 0x42, 0x4b].every((byte, i) => head[i] === byte);
};
const entryNamed = (zip: JSZip, pattern: RegExp) => zip.file(pattern)[0];
const withMark = (text: string) => (text.startsWith('﻿') ? text : `﻿${text}`);
const unmarked = (text: string) => text.replace(/^﻿/, '');

/** Highest number used in each series, e.g. { '26-27': 14, 'Q:26-27': 3 }. */
export function highestNumbers(records: readonly InvoiceRecord[]): Record<string, number> {
  const highest: Record<string, number> = {};
  for (const record of records) {
    const parsed = record.status === 'draft' ? null : parseNumber(record.invoiceNo);
    if (!parsed) continue;
    const series = ({ QTN: 'Q:', CN: 'C:', DN: 'D:' } as Record<string, string>)[parsed.prefix.toUpperCase()] ?? '';
    const key = `${series}${parsed.fy}`;
    highest[key] = Math.max(highest[key] || 0, parsed.seq);
  }
  return highest;
}

async function writeBytes(folder: FileSystemDirectoryHandle, name: string, data: string | ArrayBuffer | Uint8Array<ArrayBuffer>): Promise<void> {
  const writable = await (await folder.getFileHandle(name, { create: true })).createWritable();
  try {
    await writable.write(data);
    await writable.close();
  } catch (error) {
    await writable.abort().catch(() => undefined);
    throw error;
  }
}

/** Restoring a backup into the connected folder, and opening a locked one. */
@Injectable({ providedIn: 'root' })
export class Restore {
  private readonly database = inject(DatabaseService);
  private readonly backup = inject(Backup);
  private readonly store = inject(DraftStore);

  async restore(file: File, alsoTemplates: boolean, status: Status): Promise<void> {
    if (this.backup.restoring()) return;
    this.backup.restoring.set(true);
    try {
      await this.run(file, alsoTemplates, status);
    } catch (error) {
      console.error('Restore failed.', error);
      status((error as Error).message || 'The backup could not be restored.', 'text-danger');
    } finally {
      this.backup.restoring.set(false);
    }
  }

  /** Saves a locked backup as a plain ZIP, so the CSV files can be looked at. The data folder is not touched. */
  async unlock(file: File, status: Status): Promise<void> {
    if (!(await looksLocked(file))) return status('That file is not a locked backup. A .zip backup can be opened directly.', 'text-danger');
    const locked = await file.arrayBuffer();
    let plain: ArrayBuffer | undefined;
    const opened = await askBackupPassword({
      title: 'Unlock this backup', button: 'Unlock',
      text: 'Enter the password you chose when you made this backup. A plain ZIP is then saved, and your data in the app is not changed.',
      check: async (password) => {
        try {
          plain = await decryptBackup(locked, password);
          return '';
        } catch (error) {
          return (error as Error).message;
        }
      },
    });
    if (opened === null || !plain) return status('Unlock cancelled. Nothing was saved.');
    let summary = '';
    try {
      const { default: Zip } = await import('jszip');
      const zip = await Zip.loadAsync(plain);
      const parts: string[] = [];
      const readers = [['customers', parseCustomers], ['items', (text: string) => parseItems(text, this.gstSeller())], ['invoices', parseInvoices]] as const;
      for (const [kind, parse] of readers) {
        const entry = entryNamed(zip, new RegExp(`(^|/)${kind}\\.csv$`, 'i'));
        if (entry) parts.push(`${parse(await entry.async('string')).length} ${kind}`);
      }
      let made = '';
      try {
        const created = JSON.parse((await entryNamed(zip, /(^|\/)app-settings\.json$/i)?.async('string')) ?? '{}').createdAt;
        if (created) made = dateTime(created);
      } catch {
        /* no date in the backup */
      }
      summary = `Unlocked backup${made ? ` from ${made}` : ''}: ${parts.length ? parts.join(', ') : 'data files'}.`;
    } catch {
      return status('The password was right, but the backup inside could not be read.', 'text-danger');
    }
    downloadBlob(new Blob([plain], { type: 'application/zip' }), `${file.name.replace(/\.igbackup$/i, '')}-unlocked.zip`);
    status(`${summary} A plain ZIP was downloaded: keep it safe and delete it when you are done.`, 'text-success');
  }

  private async run(file: File, alsoTemplates: boolean, status: Status): Promise<void> {
    if (!this.database.connected()) return status('Connect the database first. The backup is restored into the connected CSV folder.', 'text-danger');
    status('Reading the backup…');
    let zip: JSZip;
    let password = ''; // set when the backup was locked: the safety copy is then locked with it too
    try {
      let source = await file.arrayBuffer();
      if (await looksLocked(file)) {
        status('');
        const locked = source;
        const opened = await askBackupPassword({
          title: 'This backup is locked', text: 'Enter the password you chose when you made this backup.', button: 'Open backup',
          check: async (typed) => {
            try {
              source = await decryptBackup(locked, typed);
              password = typed;
              return '';
            } catch (error) {
              return (error as Error).message;
            }
          },
        });
        if (opened === null) return status('Restore cancelled. Nothing was changed.');
      }
      const { default: Zip } = await import('jszip');
      zip = await Zip.loadAsync(source);
    } catch {
      return status('That file is not a valid ZIP backup.', 'text-danger');
    }

    // the CSV files are accepted at the top level or inside any folder
    const entries = new Map<Kind, JSZip.JSZipObject>();
    zip.forEach((path, entry) => {
      const kind = KINDS.find((name) => path.split('/').pop()!.toLowerCase() === `${name}.csv`);
      if (!entry.dir && kind && !entries.has(kind)) entries.set(kind, entry);
    });
    const found = KINDS.filter((kind) => entries.has(kind));
    if (!found.length) return status('This ZIP does not contain any of the app CSV files (customers.csv, items.csv, invoices.csv and so on).', 'text-danger');

    const texts = new Map<Kind, string>();
    const counts: string[] = [];
    let records: InvoiceRecord[] | null = null;
    try {
      for (const kind of found) {
        const text = await entries.get(kind)!.async('string');
        texts.set(kind, text);
        let count: number | null = null;
        if (kind === 'customers') parseCustomers(text);
        else if (kind === 'items') parseItems(text, this.gstSeller());
        else if (kind === 'invoices') count = (records = parseInvoices(text)).length;
        else count = readProfileImport(kind, text).length;
        counts.push(`${kind}.csv${count === null ? '' : ` (${count})`}`);
      }
    } catch (error) {
      return status(`The backup was not restored because one of its files is not valid: ${(error as Error).message}`, 'text-danger');
    }

    // pictures are put back before the CSV files, which refer to them
    const pictures: { name: string; bytes: Uint8Array<ArrayBuffer> }[] = [];
    for (const entry of zip.file(/(^|\/)images\/[0-9a-f]{16}\.[a-z]+$/i)) {
      pictures.push({ name: entry.name.split('/').pop()!, bytes: (await entry.async('uint8array')) as Uint8Array<ArrayBuffer> });
    }

    let settings: Record<string, unknown> | null = null;
    try {
      settings = JSON.parse((await entryNamed(zip, /(^|\/)app-settings\.json$/i)?.async('string')) ?? 'null');
    } catch {
      /* damaged: nothing is taken from it */
    }
    const templates = settings?.['templates'];
    const restoreTemplates = Boolean(templates) && alsoTemplates;
    const highest = records ? highestNumbers(records) : null;
    const missing = KINDS.filter((kind) => !entries.has(kind));
    const locked = password || this.backup.meta().protect ? ' (locked with a password too)' : '';
    const message = `Restore this backup?\n\nIt will REPLACE your current data in: ${counts.join(', ')}.`
      + (missing.length ? `\nNot in the backup, so left as they are: ${missing.map((kind) => `${kind}.csv`).join(', ')}.` : '')
      + (highest ? this.numbersNote(highest) : '')
      + (templates ? (restoreTemplates ? '\nTemplate settings will be replaced by the ones in the backup.' : '\nYour template settings are kept as they are.') : '')
      + '\nYour invoice numbering is kept as it is.'
      + `\n\nYour current data is downloaded first as a safety copy${locked}, and if anything fails while restoring, your current files are put back.`;
    if (!window.confirm(message)) return status('Restore cancelled. Nothing was changed.');

    const done = await this.database.rewrite(async (folder) => {
      // before changing anything: make sure every file can be written, and remember exactly what it holds now
      const before = new Map<Kind, ArrayBuffer>();
      try {
        status('Checking that every file can be written…');
        for (const kind of found) {
          const handle = await folder.getFileHandle(`${kind}.csv`);
          await (await handle.createWritable({ keepExistingData: true })).abort(); // opened and thrown away
          before.set(kind, await (await handle.getFile()).arrayBuffer());
        }
      } catch (error) {
        status(`Nothing was changed. ${(error as Error).message || 'A file could not be written.'}`, 'text-danger');
        return false;
      }

      // the safety copy is locked when this backup was locked, or when locking is switched on
      const safety = password || (await this.backup.passwordForNewBackup('Lock the safety copy with a password'));
      if (safety === null) {
        status('Restore cancelled. Nothing was changed.');
        return false;
      }

      const written: Kind[] = [];
      try {
        status('Saving a safety copy of your current data…');
        await this.backup.download(safety, true);
        status('Restoring…');
        if (pictures.length) await this.writePictures(folder, pictures);
        for (const kind of found) {
          try {
            await writeBytes(folder, `${kind}.csv`, withMark(texts.get(kind)!));
          } catch (error) {
            throw new Error(`Could not write ${kind}.csv: ${(error as Error).message}`);
          }
          written.push(kind);
        }
        for (const kind of found) {
          const now = await (await (await folder.getFileHandle(`${kind}.csv`)).getFile()).text();
          if (unmarked(now) !== unmarked(texts.get(kind)!)) throw new Error(`${kind}.csv does not match the backup after writing.`);
        }
      } catch (error) {
        const stuck: string[] = [];
        for (const kind of [...written].reverse()) {
          await writeBytes(folder, `${kind}.csv`, before.get(kind)!).catch(() => stuck.push(`${kind}.csv`));
        }
        await this.database.reload().catch(() => undefined);
        const reason = (error as Error).message;
        status(stuck.length
          ? `The restore failed (${reason}) and ${stuck.join(', ')} could not be put back. Restore your safety copy (before-restore-….zip) from the Downloads folder.`
          : `The restore failed (${reason}). Your previous data was put back, so nothing has changed.`, 'text-danger');
        return false;
      }

      for (const [name, parse] of EXTRAS) {
        const entry = entryNamed(zip, new RegExp(`(^|/)${name}\\.csv$`, 'i'));
        if (!entry) continue;
        try {
          const text = await entry.async('string');
          parse(text); // must be readable
          await writeBytes(folder, `${name}.csv`, withMark(text));
        } catch (error) {
          console.warn(`${name}.csv in the backup could not be restored.`, error);
        }
      }
      // the edit log is never replaced: a row says that the data was restored
      await appendToLog(folder as unknown as WritableFolder, [['Backup', 'Restored', 'All data files', 'data restored from a backup file', '', '']])
        .catch((error) => console.warn('Could not add to the edit log.', error));
      return true;
    });
    if (!done) return;

    if (restoreTemplates) this.store.saveTemplates(readTemplates(templates));
    if (highest) this.store.raiseCounters(highest);
    try {
      // a backup made before pictures were stored once
      await this.database.rewrite((folder) => this.database.cleanPictures(folder));
      await this.database.reload();
      status(`Backup restored: ${found.length} file${found.length === 1 ? '' : 's'} replaced. A safety copy of the previous data was downloaded.`, 'text-success');
    } catch (error) {
      status(`The files were restored, but the app could not reload them: ${(error as Error).message}. Reload the page.`, 'text-danger');
    }
  }

  /** Invoice numbers never go backwards: the next follows the highest used in the backup or in your data. */
  private numbersNote(backup: Record<string, number>): string {
    const fy = financialYearLabel(isoDate());
    const numbering = this.store.numbering();
    const current = highestNumbers(this.database.data()?.invoices ?? []);
    const mine = Math.max(Number(numbering.counters[fy]) || 0, current[fy] || 0);
    const theirs = backup[fy] || 0;
    const format = (seq: number) => `${numbering.prefix}/${fy}/${String(seq).padStart(3, '0')}`;
    return `\nInvoice numbers: the backup's highest is ${theirs ? format(theirs) : 'none this year'} and yours is ${mine ? format(mine) : 'none this year'}. `
      + `Numbers already used are never given again, so the next invoice will be ${format(Math.max(mine, theirs) + 1)}.`;
  }

  /** A picture that is already there is left alone: its name is its fingerprint. */
  private async writePictures(folder: FileSystemDirectoryHandle, pictures: { name: string; bytes: Uint8Array<ArrayBuffer> }[]): Promise<void> {
    const images = await folder.getDirectoryHandle('images', { create: true });
    for (const { name, bytes } of pictures) {
      try {
        await images.getFileHandle(name);
      } catch {
        await writeBytes(images, name, bytes);
      }
    }
  }

  private gstSeller(): boolean {
    const draft = loadDraft().seller;
    return taxModeOf(draft.name ? draft : this.database.data()?.sellers[0]) === 'gst';
  }
}
