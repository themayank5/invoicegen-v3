import { Component, inject } from '@angular/core';
import { sampleMode, setSampleMode } from '../core/backup/sample-mode';
import { DatabaseService } from '../core/database/database.service';
import { DraftStore } from '../core/draft.service';
import { blankDraft } from '../domain/draft';

/** The yellow bar shown while the sample folder is connected. */
@Component({
  selector: 'app-sample-banner',
  template: `
    @if (sample()) {
      <div class="no-print sample-banner" id="sampleBanner" role="status">
        <span class="sample-banner-icon" aria-hidden="true">🧪</span>
        <div class="sample-banner-text">
          <strong>You are using sample data</strong>
          <span>Everything here is made up, and changes stay in the sample folder. Disconnect it when you are ready to set up your own business.</span>
        </div>
        <button type="button" class="sample-banner-btn" id="btnSampleDisconnect" (click)="disconnect()"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5"/><path d="M21 12H9"/></svg><span>Disconnect sample data</span></button>
      </div>
    }
  `,
  host: { style: 'display: contents' },
})
export class SampleBanner {
  private readonly database = inject(DatabaseService);
  private readonly store = inject(DraftStore);
  protected readonly sample = sampleMode;

  /** The sample folder is let go (nothing in it is deleted) and the app starts like a first visit. */
  protected async disconnect(): Promise<void> {
    await this.database.disconnect();
    this.store.edit({ ...blankDraft(), round: this.store.roundDefault(), lang: this.store.draft()['lang'] });
    setSampleMode(false);
    location.reload();
  }
}
