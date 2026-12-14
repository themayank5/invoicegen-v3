import { Injectable, computed, inject, signal } from '@angular/core';
import { DatabaseService } from './database/database.service';

export type TrashKind = 'invoice' | 'customer' | 'item';

export interface TrashEntry {
  id: string;
  kind: TrashKind;
  label: string;
  deletedAt: number;
  index: number; // where it was in its list
  data: any;
}

export const TRASH_DAYS = 30;
export const DAY_MS = 86400000;
const KEY = 'invoicegen_trash_v1';
const MAX = 300;

/** Deleted records, kept in this browser for 30 days. */
@Injectable({ providedIn: 'root' })
export class Trash {
  private readonly database = inject(DatabaseService);
  private readonly list = signal<TrashEntry[]>(this.read());
  readonly entries = this.list.asReadonly();
  readonly count = computed(() => this.list().length);

  add(kind: TrashKind, records: { label: string; data: unknown; index: number }[]): TrashEntry[] {
    const now = Date.now();
    const added = records.map((r, i) => ({ ...r, kind, deletedAt: now, id: `${now.toString(36)}${i}${Math.random().toString(36).slice(2, 7)}` }));
    this.write([...this.list(), ...added]);
    return added;
  }

  purge(entry: TrashEntry): void {
    this.write(this.list().filter((e) => e.id !== entry.id));
  }

  empty(): void {
    this.write([]);
  }

  /** Puts one record back. A refusal says why, and the record stays in the trash. */
  async restoreOne(entry: TrashEntry): Promise<void> {
    if (!this.list().some((e) => e.id === entry.id)) throw new Error('That item is no longer in the trash.');
    const { putBack } = await import('./trash-restore');
    await putBack(this.database, entry);
    this.purge(entry);
  }

  /** Puts records back in the data folder, each in its old place. Those already there are skipped and stay in the trash. */
  async restore(entries: readonly TrashEntry[]): Promise<{ restored: number; skipped: number }> {
    const { putAllBack } = await import('./trash-restore');
    const total = { restored: 0, skipped: 0 };
    await putAllBack(this.database, entries, (done, skipped) => {
      this.write(this.list().filter((e) => !done.has(e.id)));
      total.restored += done.size;
      total.skipped += skipped;
    });
    return total;
  }

  private read(): TrashEntry[] {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(KEY) || '[]');
      const cutoff = Date.now() - TRASH_DAYS * DAY_MS;
      return Array.isArray(saved) ? saved.filter((e) => e && e.data && e.deletedAt > cutoff) : [];
    } catch {
      return [];
    }
  }

  private write(entries: TrashEntry[]): void {
    const kept = entries.slice(-MAX);
    this.list.set(kept);
    try {
      localStorage.setItem(KEY, JSON.stringify(kept));
    } catch (error) {
      console.warn('Could not save the trash.', error);
    }
  }
}
