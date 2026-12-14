import { Component, computed, inject, input } from '@angular/core';
import { AutoBackup } from '../../core/backup/auto-backup.service';
import { Backup } from '../../core/backup/backup.service';

/** The notice at the top of the app when automatic backup needs the user. Creating it also starts the automatic backup clock. */
@Component({
  selector: 'app-auto-backup-notice',
  host: { style: 'display: contents' },
  template: `
    @if (text(); as message) {
      <div class="backup-reminder no-print" id="autoBackupNotice" role="alert">
        <span>{{ message }}</span>
        <span class="backup-reminder-actions">
          <button type="button" class="btn btn-sm btn-light" (click)="auto.run(true)">{{ auto.notice() === 'permission' ? 'Allow access' : auto.notice() === 'password' ? 'Enter password' : 'Try again' }}</button>&ngsp;
          <button type="button" class="btn btn-sm btn-link" (click)="auto.noticeHidden.set(true)">{{ auto.notice() === 'password' ? 'Skip this time' : 'Not now' }}</button>
        </span>
      </div>
    }
  `,
})
export class AutoBackupNotice {
  readonly onBackupPage = input(false);
  protected readonly auto = inject(AutoBackup);
  private readonly backup = inject(Backup);

  protected readonly text = computed(() => {
    const notice = this.auto.notice();
    const meta = this.backup.meta();
    if (!notice || this.auto.noticeHidden() || !meta.autoOn || !this.auto.available() || this.onBackupPage()) return '';
    if (notice === 'permission') return `Automatic backup: allow access to the folder “${meta.autoFolderName || 'you chose'}” so copies can be saved.`;
    return notice === 'password' ? 'Automatic backup is waiting for your password.' : `Automatic backup: ${this.auto.problem()}`;
  });
}
