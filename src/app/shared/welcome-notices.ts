import { Component, computed, inject } from '@angular/core';
import { sampleMode } from '../core/backup/sample-mode';
import { DatabaseService } from '../core/database/database.service';
import { DraftStore } from '../core/draft.service';
import { Onboarding } from '../core/onboarding';

/** "Welcome!" and "Add your business details": shown on Generate Invoice and on the Dashboard. */
@Component({
  selector: 'app-welcome-notices',
  template: `
    @if (firstRun()) {
      <div class="alert alert-info no-print first-run-notice" id="firstRunNotice" role="status">
        <div><strong>Welcome!</strong> Set up your business so your name and address appear on every invoice, or try the app with sample data first.</div>
        <div class="first-run-actions">
          <button type="button" class="btn btn-sm btn-primary" id="btnFirstRunSetup" (click)="onboarding.open('start')">Set up my business</button>&ngsp;
          <button type="button" class="btn btn-sm btn-outline-primary" id="btnFirstRunSample" (click)="onboarding.open('sample')">Try sample data</button>
        </div>
      </div>
    }
    @if (missingBusiness()) {
      <div class="alert alert-info no-print first-run-notice" id="missingBusinessNotice" role="status">
        <div><strong>Add your business details.</strong> Your name and address are not on your invoices yet.</div>
        <div class="first-run-actions"><button type="button" class="btn btn-sm btn-primary" id="btnMissingBusiness" (click)="onboarding.open('business')">Add business details</button></div>
      </div>
    }
  `,
  host: { style: 'display: contents' },
})
export class WelcomeNotices {
  private readonly database = inject(DatabaseService);
  private readonly store = inject(DraftStore);
  protected readonly onboarding = inject(Onboarding);

  private readonly noBusiness = computed(() => !String(this.store.draft().seller.name || '').trim() && !sampleMode());
  private readonly emptyFolder = computed(() => {
    const data = this.database.data();
    return !data || [data.customers, data.items, data.invoices, data.sellers, data.banks, data.terms].every((list) => !list.length);
  });
  protected readonly firstRun = computed(() => this.noBusiness() && this.emptyFolder());
  protected readonly missingBusiness = computed(() => this.noBusiness() && !this.emptyFolder());
}
