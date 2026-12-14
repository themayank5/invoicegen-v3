import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { askBackupPassword } from '../../shared/backup-password';
import { Toasts } from '../../shared/toasts';
import { DatabaseService } from '../database/database.service';
import { forgetBackupFolder, rememberBackupFolder, savedBackupFolder } from '../database/folder-store';
import { autoDue } from './backup-meta';
import { backupFileName } from './backup-zip';
import { Backup } from './backup.service';
import { sampleMode } from './sample-mode';

/** Only files with this name are ever deleted from the backup folder. */
const OUR_COPY = /^invoice-backup-auto-\d{4}-\d{2}-\d{2}-\d{4}\.(zip|igbackup)$/;

type Access = { mode: 'readwrite' };
type Directory = FileSystemDirectoryHandle & {
  queryPermission(access: Access): Promise<PermissionState>;
  requestPermission(access: Access): Promise<PermissionState>;
  values(): AsyncIterable<FileSystemHandle>;
};
type PickerWindow = Window & { showDirectoryPicker?: (options: Access & { id: string; startIn: string }) => Promise<Directory> };
export type AutoNotice = '' | 'permission' | 'password' | 'problem';

/**
 * Automatic backup copies into a second folder, saved while the app is open. A locked copy needs the password once each time
 * the app is opened (it is never stored), and no window is ever opened without a click.
 */
@Injectable({ providedIn: 'root' })
export class AutoBackup {
  private readonly database = inject(DatabaseService);
  private readonly backup = inject(Backup);
  private readonly toasts = inject(Toasts);

  /** undefined while it is being read. */
  private readonly folder = signal<Directory | null | undefined>(undefined);
  readonly directory = this.folder.asReadonly();
  readonly needsPermission = signal(false);
  readonly problem = signal('');
  readonly notice = signal<AutoNotice>('');
  /** "Not now": no notice again until the app is opened again. */
  readonly noticeHidden = signal(false);
  private readonly password = signal('');
  private running = false;

  readonly supported = typeof (window as PickerWindow).showDirectoryPicker === 'function';
  readonly available = computed(() => this.supported && this.database.connected() && !sampleMode());
  readonly waitingForPassword = computed(() => this.backup.meta().autoLock && !this.password() && this.notice() === 'password');

  constructor() {
    const tick = () => void this.tick();
    const visible = () => {
      if (!document.hidden) setTimeout(tick, 1500);
    };
    const clock = setInterval(tick, 60 * 1000);
    const first = setTimeout(tick, 6000);
    document.addEventListener('visibilitychange', visible);
    inject(DestroyRef).onDestroy(() => {
      clearInterval(clock);
      clearTimeout(first);
      document.removeEventListener('visibilitychange', visible);
    });
    void this.look();
  }

  /** Reads the remembered folder and whether the browser still allows it. */
  async look(): Promise<void> {
    const folder = ((await savedBackupFolder().catch(() => undefined)) as Directory | undefined) ?? null;
    this.folder.set(folder);
    if (folder) this.needsPermission.set((await folder.queryPermission({ mode: 'readwrite' }).catch(() => 'granted')) !== 'granted');
  }

  /** `manual`: the user pressed a button, so the browser may ask for permission and the password window may open. */
  async run(manual = false): Promise<boolean> {
    if (this.running || !this.available()) return false;
    if (!manual && this.backup.meta().autoLock && !this.password()) {
      this.notice.set('password'); // said quietly: no window opens by itself
      return false;
    }
    this.running = true;
    this.problem.set('');
    try {
      const folder = (await savedBackupFolder()) as Directory | undefined;
      this.folder.set(folder ?? null);
      if (!folder) {
        this.backup.change({ autoFolderName: '' });
        this.problem.set('The backup folder is not set. Choose a folder.');
        return false;
      }
      let permission = await folder.queryPermission({ mode: 'readwrite' });
      if (permission !== 'granted' && manual) permission = await folder.requestPermission({ mode: 'readwrite' });
      this.needsPermission.set(permission !== 'granted');
      if (permission !== 'granted') {
        this.notice.set('permission');
        return false;
      }

      let password = '';
      if (this.backup.meta().autoLock) {
        password = this.password();
        if (!password) {
          const typed = await askBackupPassword({
            title: 'Lock the automatic backups with a password', button: 'OK', confirm: true,
            text: 'This password is used for the automatic copies until you close the app. It is not saved, so you will be asked again next time.',
          });
          if (typed === null) {
            this.notice.set('password');
            return false;
          }
          password = typed;
          this.password.set(typed);
        }
      }

      const { blob, extension } = await this.backup.file(password);
      const handle = await folder.getFileHandle(backupFileName(extension, 'invoice-backup-auto'), { create: true });
      const writable = await handle.createWritable();
      try {
        await writable.write(blob);
        await writable.close();
      } catch (error) {
        await writable.abort().catch(() => undefined);
        throw error;
      }
      // read it back: never trust a copy that was not checked
      if ((await handle.getFile()).size !== blob.size) throw new Error('The copy was written, but it is not the right size.');
      await this.prune(folder);

      const now = new Date().toISOString();
      // a copy in the folder is a backup: the reminder can rest
      this.backup.change({ lastAuto: now, lastBackup: now, snoozeUntil: null, autoFolderName: folder.name });
      this.notice.set('');
      if (manual) this.toasts.show(`Backup copy saved in the folder “${folder.name}”.`, 'success');
      return true;
    } catch (error) {
      console.error('Automatic backup failed.', error);
      const { name, message } = error as Error;
      this.problem.set(['NotFoundError', 'NotAllowedError', 'InvalidStateError'].includes(name)
        ? 'The backup folder could not be reached. If it is on a pen drive or disk, plug it in. No copy was saved.'
        : `No copy was saved: ${message || 'something went wrong'}`);
      this.notice.set('problem');
      return false;
    } finally {
      this.running = false;
    }
  }

  async chooseFolder(): Promise<void> {
    const picker = (window as PickerWindow).showDirectoryPicker;
    if (!picker) {
      this.toasts.show('This browser cannot save to a folder. Use Chrome or Edge.', 'error');
      return;
    }
    let folder: Directory;
    try {
      folder = await picker.call(window, { id: 'invoicegen-backup-copy', mode: 'readwrite', startIn: 'documents' });
    } catch (error) {
      if ((error as Error).name !== 'AbortError') this.toasts.show((error as Error).message || 'Could not open that folder.', 'error');
      return;
    }
    // a backup next to the data it protects is no protection
    if (await this.database.holdsFolder(folder).catch(() => false)) {
      this.toasts.show('Choose a different folder: the backups cannot go in your data folder.', 'error', { duration: 8000 });
      return;
    }
    await rememberBackupFolder(folder);
    this.folder.set(folder);
    this.noticeHidden.set(false);
    this.password.set('');
    this.backup.change({ autoOn: true, autoFolderName: folder.name, lastAuto: null });
    await this.run(true);
  }

  /** Forgets the folder and switches automatic backup off. */
  async removeFolder(): Promise<void> {
    await forgetBackupFolder().catch(() => undefined);
    this.folder.set(null);
    this.problem.set('');
    this.notice.set('');
    this.password.set('');
    this.backup.change({ autoOn: false, autoFolderName: '', lastAuto: null });
  }

  setOn(on: boolean): void {
    this.noticeHidden.set(false);
    if (!on) {
      this.notice.set('');
      this.problem.set('');
      this.password.set('');
    }
    this.backup.change({ autoOn: on });
    // switched on again with a folder already chosen: catch up now, while this click lets the browser ask
    if (on && autoDue(this.backup.meta())) void this.run(true);
  }

  setLock(locked: boolean): void {
    if (!locked) {
      this.password.set('');
      if (this.notice() === 'password') this.notice.set('');
    }
    this.backup.change({ autoLock: locked });
  }

  private async tick(): Promise<void> {
    if (this.backup.restoring() || !autoDue(this.backup.meta()) || document.querySelector('dialog[open]')) return;
    await this.run();
  }

  private async prune(folder: Directory): Promise<void> {
    const names: string[] = [];
    for await (const entry of folder.values()) if (entry.kind === 'file' && OUR_COPY.test(entry.name)) names.push(entry.name);
    names.sort(); // the names hold the date and time, so the oldest come first
    for (const name of names.slice(0, Math.max(0, names.length - this.backup.meta().autoKeep))) {
      await folder.removeEntry(name).catch(() => undefined); // in use or already gone: leave it
    }
  }
}
