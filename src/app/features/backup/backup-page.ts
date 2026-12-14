import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { AutoBackup } from '../../core/backup/auto-backup.service';
import { AUTO_DAYS, AUTO_KEEP, REMINDER_CHOICES, autoActive, backupState, lastBackupText, lastCopyText } from '../../core/backup/backup-meta';
import { Backup } from '../../core/backup/backup.service';
import { sampleMode } from '../../core/backup/sample-mode';
import { Restore, Status } from '../../core/backup/restore.service';
import { DatabaseService } from '../../core/database/database.service';
import { Toasts } from '../../shared/toasts';

/** Download a ZIP of the data, restore from one, automatic copies and the backup reminder. */
@Component({
  selector: 'app-backup-page',
  imports: [NgTemplateOutlet],
  templateUrl: './backup-page.html',
  host: { style: 'display: contents' },
})
export class BackupPage {
  protected readonly database = inject(DatabaseService);
  protected readonly backup = inject(Backup);
  protected readonly auto = inject(AutoBackup);
  private readonly restorer = inject(Restore);
  private readonly toasts = inject(Toasts);

  protected readonly sample = sampleMode();
  protected readonly reminderChoices = REMINDER_CHOICES;
  protected readonly autoDays = AUTO_DAYS;
  protected readonly autoKeep = AUTO_KEEP;

  protected readonly state = computed(() => backupState(this.backup.meta()));
  protected readonly last = computed(() => lastBackupText(this.backup.meta()));
  protected readonly lastCopy = computed(() => lastCopyText(this.backup.meta()));
  protected readonly automatic = computed(() => autoActive(this.backup.meta()));
  /** The label beside "Automatic copy to another folder". */
  protected readonly pill = computed<[string, string]>(() => {
    if (this.auto.problem()) return ['none', 'Problem'];
    if (this.auto.needsPermission()) return ['due', 'Needs permission'];
    return this.auto.waitingForPassword() ? ['due', 'Waiting for password'] : ['ok', 'On'];
  });

  protected readonly dragging = signal(false);
  /** Each step's message takes the place of the one before it, as in the original app. */
  private readonly status: Status = (text, type = '') => {
    if (!text) return this.toasts.clear('backup');
    this.toasts.show(text, type === 'text-danger' ? 'error' : type === 'text-success' ? 'success' : 'info', { key: 'backup' });
  };

  constructor() {
    void this.auto.look();
  }

  protected async backUpNow(): Promise<void> {
    if (!this.database.connected()) return this.status('Connect the database first, then back up.', 'text-danger');
    if (this.backup.busy()) return;
    this.backup.busy.set(true);
    try {
      const password = await this.backup.passwordForNewBackup();
      if (password === null) return this.status('Backup cancelled. Nothing was saved.');
      this.status('Preparing your backup…');
      await this.backup.download(password);
      this.status(password
        ? 'Backup downloaded and locked with your password. Keep the file somewhere safe, and keep the password safe too: nobody can recover it.'
        : 'Backup downloaded. Keep the ZIP somewhere safe, such as a pen drive or cloud drive.', 'text-success');
    } catch (error) {
      console.error('Backup failed.', error);
      this.status((error as Error).message || 'Could not create the backup.', 'text-danger');
    } finally {
      this.backup.busy.set(false);
    }
  }

  /** The chosen file is forgotten at once, so the same one can be chosen again. */
  private take(input: HTMLInputElement): File | undefined {
    const file = input.files?.[0];
    input.value = '';
    return file;
  }

  protected restore(input: HTMLInputElement, templates: boolean): void {
    const file = this.take(input);
    if (file) void this.restorer.restore(file, templates, this.status);
  }

  protected drop(event: DragEvent, templates: boolean): void {
    event.preventDefault();
    this.dragging.set(false);
    const file = event.dataTransfer?.files[0];
    if (file && this.database.connected()) void this.restorer.restore(file, templates, this.status);
  }

  protected unlock(input: HTMLInputElement): void {
    const file = this.take(input);
    if (file) void this.restorer.unlock(file, this.status);
  }

  protected setReminder(days: string): void {
    this.backup.change({ reminderDays: Number(days), snoozeUntil: null });
  }
}
