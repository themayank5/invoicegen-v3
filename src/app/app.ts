import { DOCUMENT } from '@angular/common';
import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';
import { Backup } from './core/backup/backup.service';
import { AutoBackupNotice } from './features/backup/auto-backup-notice';
import { sampleMode } from './core/backup/sample-mode';
import { DatabaseService } from './core/database/database.service';
import { DraftStore } from './core/draft.service';
import { Onboarding } from './core/onboarding';
import { DatabaseGate } from './features/welcome/database-gate';
import { WelcomeWindow } from './features/welcome/welcome-window';
import { SampleBanner } from './shared/sample-banner';
import { LANGUAGES, Language } from './core/i18n/language';
import { Printer } from './core/printer';
import { Pwa } from './core/pwa';
import { PageHeading } from './layout/page-heading';
import { PrintArea } from './shared/invoice-sheet/print-area';
import { Sidebar } from './layout/sidebar';
import { ConfirmDialog } from './shared/confirm';
import { ToastLayer, Toasts } from './shared/toasts';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, Sidebar, ConfirmDialog, ToastLayer, PrintArea, AutoBackupNotice, SampleBanner, WelcomeWindow, DatabaseGate],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  private readonly router = inject(Router);
  private readonly document = inject(DOCUMENT);

  private readonly current = toSignal(
    this.router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      map((event) => {
        const data = this.router.routerState.snapshot.root.firstChild?.data;
        return { url: event.urlAfterRedirects, heading: data?.['heading'] ?? '', intro: data?.['intro'] ?? '' };
      }),
    ),
    { initialValue: { url: '', heading: '', intro: '' } },
  );

  private readonly heading = inject(PageHeading);
  protected readonly page = computed(() => ({ ...this.current(), ...this.heading.override() }));
  protected readonly languages = LANGUAGES;
  protected readonly language = inject(Language);
  protected readonly pwa = inject(Pwa);
  protected readonly backup = inject(Backup);
  private readonly toasts = inject(Toasts);
  protected readonly printer = inject(Printer);
  protected readonly sidebarOpen = signal(false);

  private readonly database = inject(DatabaseService);
  protected readonly onboarding = inject(Onboarding);
  protected readonly sample = sampleMode;
  /** Nothing can be saved without the data folder, so the app is locked until it is connected. */
  protected readonly locked = computed(
    () => this.database.ready() && !this.database.connected() && !this.database.firstVisit() && !this.onboarding.step(),
  );
  protected readonly covered = computed(() => this.locked() || !!this.onboarding.step());
  /** The website's "Try it for free" link asks for the welcome window, even if a folder was used here before. */
  private readonly welcomeAsked = /[?&]welcome\b/.test(this.document.location.hash);

  constructor() {
    inject(DraftStore); // it has work to do when a folder is opened
    void this.database.restore();
    void import('./shared/select-menu').then((m) => m.installSelectMenu(this.document));

    // asked once: a refresh of the page must not ask again
    if (this.welcomeAsked) {
      const { history, location } = this.document.defaultView!;
      history.replaceState(history.state, '', location.href.replace(/[?&]welcome\b/, ''));
    }

    // a first visit, or a visit from the website, is welcomed instead of being asked for a database
    effect(() => {
      if (!this.database.ready() || this.database.connected() || !(this.database.firstVisit() || this.welcomeAsked)) return;
      if (!this.onboarding.step() && !this.onboarding.dismissed()) untracked(() => this.onboarding.open('start'));
    });

    // the existing stylesheet styles these states from classes on <body>
    effect(() => {
      const classes = this.document.body.classList;
      classes.toggle('sidebar-open', this.sidebarOpen());
      classes.toggle('modal-open', this.covered());
      this.document.body.style.overflow = this.covered() ? 'hidden' : ''; // the page behind a window does not scroll
      classes.toggle('dashboard-mode', !this.current().url.startsWith('/generate'));
      classes.toggle('on-dashboard', this.current().url.startsWith('/dashboard')); // it shows the welcome banners too
    });
  }

  protected async backUpNow(): Promise<void> {
    try {
      await this.backup.backUp();
    } catch (error) {
      this.toasts.show((error as Error).message || 'Could not create the backup.', 'error');
    }
  }

  protected toggleSidebar(): void {
    this.sidebarOpen.update((open) => !open);
  }

  protected closeSidebar(): void {
    this.sidebarOpen.set(false);
  }
}
