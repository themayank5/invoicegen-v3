import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { askBackupPassword } from '../../shared/backup-password';
import { downloadBlob } from '../../shared/download';
import { DatabaseService } from '../database/database.service';
import { DraftStore } from '../draft.service';
import { PROTECTED_EXT, decryptBackup, encryptBackup } from './backup-crypto';
import { BACKUP_KEY, BackupMeta, mergeBackupMeta, readBackupMeta, reminderText } from './backup-meta';
import { backupFileName, buildBackupZip } from './backup-zip';
import { sampleMode } from './sample-mode';


function stored(): BackupMeta {
  try {
    return readBackupMeta(JSON.parse(localStorage.getItem(BACKUP_KEY) ?? '{}'));
  } catch {
    return readBackupMeta(null);
  }
}

@Injectable({ providedIn: 'root' })
export class Backup {
  private readonly database = inject(DatabaseService);
  private readonly store = inject(DraftStore);
  private readonly record = signal(stored());
  /** What is remembered about backups: the same record as the original app. */
  readonly meta = this.record.asReadonly();
  readonly busy = signal(false);
  /** While a restore runs the automatic copy waits. */
  readonly restoring = signal(false);

  readonly reminder = computed(() => (this.database.connected() && !sampleMode() ? reminderText(this.meta()) : ''));

  constructor() {
    // a backup made from another browser, or by the original app, is recorded in the folder
    effect(() => {
      const settings = this.database.data()?.settings;
      if (settings) untracked(() => this.keep(mergeBackupMeta(this.meta(), settings['backup'], this.database.folderIsNewer(settings))));
    });
  }

  remindTomorrow(): void {
    this.change({ snoozeUntil: new Date(Date.now() + 86400000).toISOString() });
  }

  /** Kept in this browser and, when it may be written, in the data folder. */
  change(patch: Partial<BackupMeta>): void {
    this.keep({ ...this.meta(), ...patch });
    const { snoozeUntil: _, ...shared } = this.meta(); // "remind me tomorrow" is this browser's own
    void this.database.updateSettings({ backup: shared });
  }

  /** Downloads the backup. Returns false when the password window was cancelled. */
  async backUp(): Promise<boolean> {
    if (this.busy()) return false;
    this.busy.set(true);
    try {
      const password = await this.passwordForNewBackup();
      if (password === null) return false;
      await this.download(password);
      return true;
    } finally {
      this.busy.set(false);
    }
  }

  /** '' when backups are not locked; null when the password window was cancelled. */
  async passwordForNewBackup(title = 'Lock this backup with a password'): Promise<string | null> {
    if (!this.meta().protect) return '';
    return askBackupPassword({ title, text: 'The backup file can then be opened only with this app and this password.', button: 'Back up', confirm: true });
  }

  /** The backup as a file: the ZIP, or the ZIP locked with the password. */
  async file(password: string): Promise<{ blob: Blob; extension: string }> {
    const files = await this.database.backupFiles();
    // the template and numbering choices in use, also when the folder has not been told of them yet
    files.settings = { ...files.settings, templates: this.store.templates(), numbering: this.store.numbering() };
    const zip = await buildBackupZip(files, new Date().toISOString());
    let blob = new Blob([zip], { type: 'application/zip' });
    if (password) {
      blob = await encryptBackup(zip, password);
      // open it again with the password to be sure the file is good before the user trusts it
      try {
        await decryptBackup(await blob.arrayBuffer(), password);
      } catch {
        throw new Error('The locked backup could not be checked, so nothing was saved. Try again.');
      }
    }
    return { blob, extension: password ? PROTECTED_EXT : 'zip' };
  }

  /** `safety`: the copy of the current data made before a restore, which does not count as your backup. */
  async download(password: string, safety = false): Promise<void> {
    const { blob, extension } = await this.file(password);
    downloadBlob(blob, backupFileName(extension, safety ? 'before-restore' : 'invoice-backup'));
    if (!safety) this.change({ lastBackup: new Date().toISOString(), snoozeUntil: null });
  }

  private keep(meta: BackupMeta): void {
    this.record.set(meta);
    try {
      // the original app keeps more in this record (automatic backup), so only these fields are changed
      const all = JSON.parse(localStorage.getItem(BACKUP_KEY) ?? '{}') as object;
      localStorage.setItem(BACKUP_KEY, JSON.stringify({ ...all, ...meta }));
    } catch {
      /* storage blocked */
    }
  }
}
