import { signal } from '@angular/core';
import { InvoiceTab } from '../../domain/invoice-list';
import { InvoiceRecord } from '../../domain/invoices';

/** The invoice tabs, and the E-way Bills tab of a business that charges GST. */
export type PageTab = InvoiceTab | 'eway';

/** The tab of View All Invoices: kept while the app is open, and other pages can choose it. */
export const chosenTab = signal<PageTab>('saved');

/** An invoice another page asked to see: View All Invoices opens its preview when it appears. */
export const askedPreview = signal<InvoiceRecord | null>(null);

/** A button pressed on an invoice shown on another page: View All Invoices carries it out. */
export const askedAction = signal<{ action: 'cancel' | 'credit' | 'debit' | 'eway'; record: InvoiceRecord } | null>(null);
