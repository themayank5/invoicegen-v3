import { Component, computed, inject, linkedSignal, output, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive } from '@angular/router';
import { filter, map } from 'rxjs';
import { DatabaseService } from '../core/database/database.service';
import { Pwa } from '../core/pwa';
import { Trash } from '../core/trash';
import { Confirm } from '../shared/confirm';
import type { DatabaseDialog } from './database-dialog';
import { DatabaseDialogs } from './database-dialogs';

type Menu = 'reports' | 'purchases' | null;

/** The submenu that holds a page, so it is open when that page is shown. */
const menuFor = (url: string): Menu =>
  /^\/(reports|gst-return)/.test(url) ? 'reports' : /^\/(purchases|suppliers|expenses)/.test(url) ? 'purchases' : null;

@Component({
  selector: 'app-sidebar',
  imports: [RouterLink, RouterLinkActive, DatabaseDialogs],
  templateUrl: './sidebar.html',
  styleUrl: './sidebar.css',
  host: { '(document:click)': 'databaseMenuOpen.set(false)' },
})
export class Sidebar {
  readonly navigated = output<void>();

  protected readonly database = inject(DatabaseService);
  protected readonly pwa = inject(Pwa);
  protected readonly trash = inject(Trash);
  private readonly router = inject(Router);
  private readonly url = toSignal(
    this.router.events.pipe(filter((event) => event instanceof NavigationEnd), map((event) => event.urlAfterRedirects)),
    { initialValue: this.router.url },
  );

  // a submenu stays open after leaving its pages; only the invoice page closes it, as in the original
  protected readonly openMenu = linkedSignal<string, Menu>({
    source: () => this.url(),
    computation: (url, previous) => menuFor(url) ?? (url.startsWith('/generate') ? null : (previous?.value ?? null)),
  });
  protected readonly databaseMenuOpen = signal(false);
  protected readonly dialog = signal<DatabaseDialog | null>(null);
  private readonly confirm = inject(Confirm);

  protected toggleMenu(menu: Menu): void {
    this.openMenu.update((open) => (open === menu ? null : menu));
  }

  protected ask(dialog: DatabaseDialog): void {
    this.databaseMenuOpen.set(false);
    this.dialog.set(dialog);
  }

  /** Testing only: forget what this browser keeps, as on a first visit. The data folder is not touched. */
  protected async clearBrowserData(): Promise<void> {
    this.databaseMenuOpen.set(false);
    const yes = await this.confirm.ask(
      'Clear browser data?',
      'For testing. The app forgets what this browser keeps for it: the connected data folder, the invoice in progress, templates, numbering settings, language and Trash. It then reloads as on a first visit. Your data folder and its files are not changed.',
      'Clear and reload',
    );
    if (!yes) return;
    for (const store of [localStorage, sessionStorage]) {
      try {
        Object.keys(store).filter((key) => /^(gst_invoice|invoicegen)/.test(key)).forEach((key) => store.removeItem(key));
      } catch (error) {
        console.warn('Could not clear the browser storage.', error);
      }
    }
    await this.database.disconnect(); // forgets the remembered folder
    location.reload();
  }
}
