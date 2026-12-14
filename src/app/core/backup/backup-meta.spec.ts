import { mergeSettings } from '../database/settings-file';
import { mergeBackupMeta, readBackupMeta, reminderText } from './backup-meta';

const now = new Date('2026-12-14T10:00:00Z').getTime();
const daysAgo = (n: number) => new Date(now - n * 86400000).toISOString();

describe('backup reminder', () => {
  it('reminds when there is no backup yet', () => {
    expect(reminderText(readBackupMeta(null), now)).toContain('You have not backed up yet');
  });

  it('waits until the backup is as old as the chosen number of days', () => {
    expect(reminderText(readBackupMeta({ lastBackup: daysAgo(6) }), now)).toBe('');
    expect(reminderText(readBackupMeta({ lastBackup: daysAgo(7) }), now)).toContain('your last backup was 7 days ago');
    expect(reminderText(readBackupMeta({ lastBackup: daysAgo(7), reminderDays: 14 }), now)).toBe('');
  });

  it('stays quiet when switched off or snoozed', () => {
    expect(reminderText(readBackupMeta({ reminderDays: 0 }), now)).toBe('');
    expect(reminderText(readBackupMeta({ snoozeUntil: daysAgo(-1) }), now)).toBe('');
    expect(reminderText(readBackupMeta({ snoozeUntil: daysAgo(1) }), now)).not.toBe('');
  });

  it('words it differently when automatic backup is on', () => {
    const meta = readBackupMeta({ autoOn: true, autoFolderName: 'Pen drive', reminderDays: 0, lastBackup: daysAgo(9) });
    expect(reminderText(meta, now)).toContain('Automatic backup has not saved a copy for 9 days');
  });

  it('counts the newest backup, whichever side made it', () => {
    const local = readBackupMeta({ lastBackup: daysAgo(1), protect: false });
    const merged = mergeBackupMeta(local, { lastBackup: daysAgo(30), protect: true }, true);
    expect(merged.lastBackup).toBe(daysAgo(1));
    expect(merged.protect).toBe(true);
    expect(mergeBackupMeta(local, { protect: true }, false).protect).toBe(false);
  });
});

describe('app-settings.json', () => {
  it('changes only what is given and keeps what the original wrote', () => {
    const current = { app: 'invoice-app', version: 1, numbering: { prefix: 'INV' }, backup: { protect: true, autoKeep: 10 } };
    expect(mergeSettings(current, { backup: { lastBackup: 'x' } }, 'now')).toEqual({
      app: 'invoice-app', version: 1, numbering: { prefix: 'INV' }, backup: { protect: true, autoKeep: 10, lastBackup: 'x' }, savedAt: 'now',
    });
  });

  it('starts a new file when there is none', () => {
    expect(mergeSettings(null, { language: 'hi' }, 'now')).toEqual({ app: 'invoice-app', version: 1, language: 'hi', savedAt: 'now' });
  });
});
