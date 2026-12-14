import { signal } from '@angular/core';
import { Bounds } from '../../domain/invoice-list';
import { ReportType, SalesGroup } from '../../domain/report-tables';

// What is chosen on Reports is kept while the app is open; the Dashboard chooses the report too.
export const reportType = signal<ReportType>('sales');
export const reportRange = signal('this-fy');
export const reportDates = signal<Bounds>(['', '']);
export const reportGroup = signal<SalesGroup>('customer');
export const reportChartBy = signal<'month' | 'fy'>('month');
/** The one customer whose invoices the party-wise report shows. */
export const reportParty = signal('');
