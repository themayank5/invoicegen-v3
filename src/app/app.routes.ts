import { ActivatedRouteSnapshot, Routes } from '@angular/router';
import { SETUP_INTROS, SetupTab } from './features/setup/setup-tabs';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
  {
    path: 'dashboard',
    title: 'Dashboard | GST Invoice Generator',
    loadComponent: () => import('./features/dashboard/dashboard-page').then((m) => m.DashboardPage),
    data: { heading: 'Dashboard', intro: 'Your business at a glance, and what needs doing next.' },
  },
  {
    path: 'generate',
    title: 'Tax Invoice Preview | GST Invoice Generator',
    loadComponent: () => import('./features/generate/generate-page').then((m) => m.GeneratePage),
    data: { heading: 'Tax Invoice Preview', intro: 'Create and preview your GST invoice.' },
  },
  {
    path: 'invoices',
    title: 'View All Invoices | GST Invoice Generator',
    loadComponent: () => import('./features/invoices/invoices-page').then((m) => m.InvoicesPage),
    data: { heading: 'View All Invoices', intro: 'Search, preview, and manage saved invoice records.' },
  },
  {
    path: 'reports',
    title: 'Reports | GST Invoice Generator',
    loadComponent: () => import('./features/reports/reports-page').then((m) => m.ReportsPage),
    data: { heading: 'Reports', intro: 'Your sales, profit and loss, and the estimated GST position, for any period. Download any report as CSV, Excel or PDF.' },
  },
  {
    path: 'gst-return',
    title: 'GST Return | GST Invoice Generator',
    loadComponent: () => import('./features/gst-return/gst-return-page').then((m) => m.GstReturnPage),
    data: { heading: 'GST Return', intro: 'Prepare your GST returns from your saved invoices. Nothing is sent anywhere.' },
  },
  {
    path: 'customers',
    title: 'Customer Details | GST Invoice Generator',
    loadComponent: () => import('./features/customers/customers-page').then((m) => m.CustomersPage),
    data: { heading: 'Customer Details', intro: 'Import, add, edit, and manage customers saved in your local directory.' },
  },
  {
    path: 'items',
    title: 'Item Details | GST Invoice Generator',
    loadComponent: () => import('./features/items/items-page').then((m) => m.ItemsPage),
    data: { heading: 'Item Details', intro: 'Import, add, edit, and manage products and services in your local catalog.' },
  },
  {
    path: 'purchases',
    title: 'Purchase Bills | GST Invoice Generator',
    loadComponent: () => import('./features/purchases/purchases-page').then((m) => m.PurchasesPage),
    data: { heading: 'Purchase Bills', intro: 'Bills from your suppliers. They add stock and record the GST you paid (input tax credit).' },
  },
  {
    path: 'suppliers',
    title: 'Suppliers | GST Invoice Generator',
    loadComponent: () => import('./features/suppliers/suppliers-page').then((m) => m.SuppliersPage),
    data: { heading: 'Suppliers', intro: 'The businesses you buy from: their GSTIN, contact details and how much you bought.' },
  },
  {
    path: 'expenses',
    title: 'Expenses | GST Invoice Generator',
    loadComponent: () => import('./features/expenses/expenses-page').then((m) => m.ExpensesPage),
    data: { heading: 'Expenses', intro: 'Money spent to run the business: rent, electricity, salaries, transport and more.' },
  },
  {
    path: 'setup',
    title: 'Business & Invoice Setup | GST Invoice Generator',
    loadComponent: () => import('./features/setup/setup-page').then((m) => m.SetupPage),
    data: { heading: 'Business & Invoice Setup' },
    // each tab (?tab=) has its own line under the title
    resolve: { intro: (route: ActivatedRouteSnapshot) => SETUP_INTROS[route.queryParamMap.get('tab') as SetupTab] ?? SETUP_INTROS.seller },
    runGuardsAndResolvers: 'paramsOrQueryParamsChange',
  },
  {
    path: 'templates',
    title: 'Invoice Templates | GST Invoice Generator',
    loadComponent: () => import('./features/templates/templates-page').then((m) => m.TemplatesPage),
    data: { heading: 'Invoice Templates', intro: 'Pick the invoice layout and style used for new invoices.' },
  },
  {
    path: 'backup',
    title: 'Backup & Restore | GST Invoice Generator',
    loadComponent: () => import('./features/backup/backup-page').then((m) => m.BackupPage),
    data: { heading: 'Backup & Restore', intro: 'Download a ZIP of all your CSV files, restore from one, and set a backup reminder.' },
  },
  {
    path: 'trash',
    title: 'Trash | GST Invoice Generator',
    loadComponent: () => import('./features/trash/trash-page').then((m) => m.TrashPage),
    data: { heading: 'Trash', intro: 'Deleted invoices, customers and items. Restore them or delete them for good.' },
  },
  { path: '**', redirectTo: 'dashboard' },
];
