import { Route, Routes } from '@angular/router';

const page = (path: string, title: string, description: string, loadComponent: NonNullable<Route['loadComponent']>): Route => ({
  path,
  title: path ? `${title} | InvoiceGen` : title,
  data: { description },
  loadComponent,
});

export const routes: Routes = [
  page('', 'InvoiceGen | GST invoicing that keeps your data on your computer',
    'Make GST invoices, track payments, purchases, expenses and stock, and prepare GSTR-1. Your business data stays in files on your own computer.',
    () => import('./pages/home').then((m) => m.Home)),
  page('pricing', 'Pricing', 'InvoiceGen plans: monthly or yearly, with a free trial.', () => import('./pages/pricing').then((m) => m.Pricing)),
  page('about', 'About Us', 'Who makes InvoiceGen and why.', () => import('./pages/about').then((m) => m.About)),
  page('contact', 'Contact Us', 'Contact InvoiceGen support and the Grievance Officer.', () => import('./pages/contact').then((m) => m.Contact)),
  page('data-security', 'Data Security', 'Where your InvoiceGen data is kept and how to keep it safe.', () => import('./pages/data-security').then((m) => m.DataSecurity)),
  page('data-retention', 'Data Retention & Export', 'How long data is kept and how to take it with you.', () => import('./pages/data-retention').then((m) => m.DataRetention)),
  page('privacy', 'Privacy Policy', 'What InvoiceGen collects, why, and your rights.', () => import('./pages/privacy').then((m) => m.Privacy)),
  page('terms', 'Terms of Service', 'The terms for using InvoiceGen.', () => import('./pages/terms').then((m) => m.Terms)),
  page('refund', 'Refund & Cancellation Policy', 'How to cancel InvoiceGen and when money is refunded.', () => import('./pages/refund').then((m) => m.Refund)),
  page('404', 'Page not found', 'This page does not exist.', () => import('./pages/not-found').then((m) => m.NotFound)),
  { path: '**', redirectTo: '404' },
];
