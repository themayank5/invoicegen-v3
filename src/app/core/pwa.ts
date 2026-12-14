/** Install as an app, offline start and the installed window's Refresh button. */
import { Injectable, inject, signal } from '@angular/core';
import { SwUpdate } from '@angular/service-worker';
import { Toasts } from '../shared/toasts';

type InstallPrompt = Event & { prompt(): Promise<void>; userChoice: Promise<unknown> };

@Injectable({ providedIn: 'root' })
export class Pwa {
  private readonly updates = inject(SwUpdate);
  private readonly toasts = inject(Toasts);
  private prompt: InstallPrompt | null = null;

  /** True once the browser says the app can be installed. */
  readonly canInstall = signal(false);
  /** An installed app window has no browser toolbar, so it gets its own Refresh button. */
  readonly installed = signal(false);
  readonly refreshing = signal(false);

  constructor() {
    window.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault();
      this.prompt = event as InstallPrompt;
      this.canInstall.set(true);
    });
    window.addEventListener('appinstalled', () => {
      this.prompt = null;
      this.canInstall.set(false);
      this.toasts.show('InvoiceGen is installed. Open it from your desktop or Start menu, then use Connect Database to pick your data folder.',
        'success', { duration: 9000 });
    });
    const standalone = window.matchMedia?.('(display-mode: standalone)');
    if (standalone) {
      this.installed.set(standalone.matches);
      standalone.addEventListener?.('change', () => this.installed.set(standalone.matches));
    }
  }

  async install(): Promise<void> {
    const prompt = this.prompt;
    if (!prompt) return;
    await prompt.prompt();
    await prompt.userChoice.catch(() => null);
    this.prompt = null;
    this.canInstall.set(false);
  }

  /** Looks for a newer version first, then reloads. */
  async refresh(): Promise<void> {
    this.refreshing.set(true);
    if (this.updates.isEnabled) {
      try {
        await Promise.race([this.updates.checkForUpdate(), new Promise((resolve) => setTimeout(resolve, 3000))]);
      } catch {
        /* offline: just reload */
      }
    }
    location.reload();
  }
}
