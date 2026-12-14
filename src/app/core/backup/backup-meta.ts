/** When the last backup was made and when to remind: the same record as the original app keeps. */
export const BACKUP_KEY = 'gst_invoice_backup_v1';
export const REMINDER_CHOICES = [[0, 'Off'], [3, 'Every 3 days'], [7, 'Every 7 days'], [14, 'Every 14 days'], [30, 'Every 30 days']] as const;
export const AUTO_DAYS = [[1, 'Every day'], [3, 'Every 3 days'], [7, 'Every 7 days'], [15, 'Every 15 days'], [30, 'Every 30 days']] as const;
export const AUTO_KEEP = [5, 10, 20] as const;

export interface BackupMeta {
  lastBackup: string | null;
  reminderDays: number;
  snoozeUntil: string | null;
  protect: boolean;
  /** Automatic copies into a second folder. */
  autoOn: boolean;
  /** Automatic copies are locked with a password; a choice of its own, apart from the manual backup. */
  autoLock: boolean;
  autoDays: number;
  autoKeep: number;
  lastAuto: string | null;
  autoFolderName: string;
}

export function readBackupMeta(value: unknown): BackupMeta {
  const saved = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const days = Number(saved['reminderDays']);
  const text = (key: string) => (typeof saved[key] === 'string' ? (saved[key] as string) : null);
  return {
    lastBackup: text('lastBackup'),
    reminderDays: REMINDER_CHOICES.some(([value]) => value === days) ? days : 7,
    snoozeUntil: text('snoozeUntil'),
    protect: saved['protect'] === true,
    autoOn: saved['autoOn'] === true,
    autoLock: saved['autoLock'] === true,
    autoDays: AUTO_DAYS.some(([value]) => value === Number(saved['autoDays'])) ? Number(saved['autoDays']) : 1,
    autoKeep: AUTO_KEEP.some((value) => value === Number(saved['autoKeep'])) ? Number(saved['autoKeep']) : 10,
    lastAuto: text('lastAuto'),
    autoFolderName: text('autoFolderName') ?? '',
  };
}

/** The folder's record of backups combined with this browser's. The newest backup always counts. */
export function mergeBackupMeta(local: BackupMeta, remote: unknown, remoteIsNewer: boolean): BackupMeta {
  if (!remote || typeof remote !== 'object') return local;
  const newest = [local.lastBackup, readBackupMeta(remote).lastBackup].filter(Boolean).sort().pop() ?? null;
  return { ...(remoteIsNewer ? readBackupMeta({ ...local, ...remote }) : local), lastBackup: newest };
}

export const daysSince = (iso: string, now = Date.now()) => Math.floor((now - new Date(iso).getTime()) / 86400000);

/** Automatic backup is working: the reminder then runs quietly as a safety net at a fixed 7 days. */
export const autoActive = (meta: BackupMeta): boolean => meta.autoOn && Boolean(meta.autoFolderName);

export const dateTime = (iso: string): string =>
  new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const ago = (days: number) => (days <= 0 ? 'today' : days === 1 ? '1 day ago' : `${days} days ago`);
export const lastBackupText = (meta: BackupMeta, now = Date.now()): string =>
  meta.lastBackup ? `Last backup: ${dateTime(meta.lastBackup)} (${ago(daysSince(meta.lastBackup, now))}).` : 'No backup has been made from this browser yet.';
export const lastCopyText = (meta: BackupMeta, now = Date.now()): string =>
  meta.lastAuto ? `Last copy: ${dateTime(meta.lastAuto)} (${ago(daysSince(meta.lastAuto, now))}).` : 'No copy has been saved yet.';

/** No backup yet, due (older than the reminder, or 30 days when the reminder is off) or up to date. */
export function backupState(meta: BackupMeta, now = Date.now()): ['none' | 'due' | 'ok', string] {
  if (!meta.lastBackup) return ['none', 'No backup yet'];
  const days = autoActive(meta) ? 7 : meta.reminderDays;
  return daysSince(meta.lastBackup, now) >= (days > 0 ? days : 30) ? ['due', 'Backup due'] : ['ok', 'Up to date'];
}

/** True when the next automatic copy should be made. */
export function autoDue(meta: BackupMeta, now = Date.now()): boolean {
  if (!autoActive(meta)) return false;
  // an hour of slack, so "every day" is not missed by minutes
  return !meta.lastAuto || now - new Date(meta.lastAuto).getTime() >= meta.autoDays * 86400000 - 3600000;
}

/** The text of the reminder banner, or '' when there is nothing to remind about. */
export function reminderText(meta: BackupMeta, now = Date.now()): string {
  const automatic = autoActive(meta);
  const days = automatic ? 7 : meta.reminderDays;
  if (days <= 0 || (meta.snoozeUntil && new Date(meta.snoozeUntil).getTime() > now)) return '';
  if (!meta.lastBackup) {
    return 'You have not backed up yet. Your CSV files are your only copy of your data. GST law needs records kept for 72 months (6 years).';
  }
  const age = daysSince(meta.lastBackup, now);
  if (age < days) return '';
  return automatic
    ? `Automatic backup has not saved a copy for ${age} days. Check the backup folder, or back up now.`
    : `Time to back up: your last backup was ${age} days ago. Your CSV files are your only copy of your data. GST law needs records kept for 72 months (6 years).`;
}
