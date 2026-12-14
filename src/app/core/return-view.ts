/** What is chosen on the GST Return page: kept while the app is open, and other pages can choose the tab. */
import { signal } from '@angular/core';
import { SectionKey } from '../domain/gstr1';

export const returnTab = signal('gstr1');
export const returnPeriod = signal(''); // '' = the period just finished
export const returnGstin = signal(''); // when the invoices carry more than one
export const openSections = signal<ReadonlySet<SectionKey>>(new Set());
export const showAllProblems = signal(false);
/** What was typed from the portal on GSTR-3B, by period, row and field. Never saved. */
export const portalTyped = signal<Readonly<Record<string, string>>>({});

/** Another data folder has its own periods. */
export function resetReturnView(): void {
  returnPeriod.set('');
  returnGstin.set('');
  openSections.set(new Set());
}
