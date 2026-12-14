import { isDevMode } from '@angular/core';

/**
 * Every business detail the website shows, in one place.
 * A value in [square brackets] is still to be filled in; the pages show it highlighted in yellow.
 */
export const INFO = {
  product: 'InvoiceGen',
  /** true shows the "draft" bar on every page. Set it to false once a lawyer has checked the policy pages. */
  draft: true,
  updated: '14 December 2026',

  company: '[Company legal name]',
  address: '[Registered office address, city, state, PIN]',
  gstin: '[GSTIN]',
  email: '[support email]',
  phone: '[support phone]',
  hours: '[for example: Monday to Saturday, 10 am to 6 pm]',
  city: '[city for courts]',

  grievanceName: '[Grievance Officer name]',
  grievanceEmail: '[grievance email]',
  grievancePhone: '[grievance phone]',

  priceMonthly: '[monthly price]',
  priceYearly: '[yearly price]',
  priceTax: '[including / excluding] GST',
  trialDays: '[number]',
  refundDays: '[number]',
  refundWorkingDays: '[5 to 7]',
  accountDeleteDays: '[number]',
  offlineDays: '[number]',

  /** Where "Try it for free" goes: the app itself, with no login for now. `welcome` opens its welcome window. */
  appUrl: (isDevMode() ? 'http://localhost:4317/' : 'https://app.example.com/') + '#/dashboard?welcome',
};
