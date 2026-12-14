import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Fill } from '../shared/fill';
import { INFO } from '../site-info';

@Component({ selector: 'app-pricing', imports: [RouterLink, Fill], templateUrl: './pricing.html' })
export class Pricing {
  protected readonly info = INFO;
  protected readonly plans = [
    { name: 'Monthly', price: INFO.priceMonthly, per: 'per month' },
    { name: 'Yearly', price: INFO.priceYearly, per: 'per year' },
  ];
  protected readonly included = [
    'GST invoices, quotations, credit and debit notes', 'Customers, items, stock and price history', 'Payments, due dates and statements',
    'Purchases, suppliers and expenses', 'Reports and GSTR-1 files', 'Backup with an optional password', 'English and Hindi',
  ];
}
