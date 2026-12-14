import { Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { DatabaseService } from '../../core/database/database.service';
import { DraftStore } from '../../core/draft.service';
import { returnTab } from '../../core/return-view';
import { taxModeRaw } from '../../domain/draft';
import { InvoiceRecord } from '../../domain/invoices';
import { askedAction, askedPreview } from '../invoices/asked-preview';
import { InvoicePreview } from '../invoices/invoice-preview';
import { GstrCard } from './gstr-card';
import { Gstr1Tab } from './gstr1-tab';
import { Gstr3bTab } from './gstr3b-tab';
import { ReturnSource } from './return-source';
import { TABS } from './return-tabs';

@Component({
  selector: 'app-gst-return-page',
  imports: [GstrCard, Gstr1Tab, Gstr3bTab, InvoicePreview],
  providers: [ReturnSource],
  templateUrl: './gst-return-page.html',
  host: { style: 'display: contents' },
})
export class GstReturnPage {
  protected readonly database = inject(DatabaseService);
  private readonly store = inject(DraftStore);
  private readonly router = inject(Router);

  protected readonly tabs = TABS;
  protected readonly tab = computed(() => (TABS.some((t) => t.key === returnTab()) ? returnTab() : TABS[0].key));
  protected readonly composition = computed(() => taxModeRaw(this.store.draft().seller) === 'composition');
  protected readonly preview = signal<InvoiceRecord | null>(null);

  protected choose(key: string, event: Event): void {
    returnTab.set(key);
    const button = event.currentTarget as HTMLElement;
    // a row of tabs that scrolls on a phone keeps the chosen one in view
    setTimeout(() => button.scrollIntoView({ inline: 'center', block: 'nearest' }), 60);
  }

  /** As the original: closing a document opened from here ends on View All Invoices. */
  protected closePreview(): void {
    this.preview.set(null);
    void this.router.navigate(['/invoices']);
  }

  protected handOver(action: 'cancel' | 'credit' | 'debit' | 'eway', record: InvoiceRecord): void {
    askedAction.set({ action, record });
    askedPreview.set(record);
    void this.router.navigate(['/invoices']);
    this.preview.set(null);
  }
}
