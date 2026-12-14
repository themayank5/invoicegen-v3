import { Component, inject, signal } from '@angular/core';
import { DatabaseService } from '../../core/database/database.service';

/** Everything saved goes into the data folder, so while it is not connected this window covers the app. */
@Component({
  selector: 'app-database-gate',
  template: `
    <div class="modal-backdrop fade show"></div>
    <div class="modal fade show d-block no-print database-gate" id="databaseGateModal" tabindex="-1" role="dialog" aria-modal="true" aria-labelledby="databaseGateTitle" aria-describedby="databaseGateMessage">
      <div class="modal-dialog modal-dialog-centered">
        <div class="modal-content">
          <div class="modal-header database-gate-header">
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 3 2 20h20L12 3Z" fill="#fef3c7" stroke="#b45309" stroke-width="1.6" stroke-linejoin="round"/><path d="M12 9.5v5M12 17.6v.2" stroke="#b45309" stroke-width="1.8" stroke-linecap="round"/></svg>
            <h5 class="modal-title" id="databaseGateTitle">Connect your database to continue</h5>
          </div>
          <div class="modal-body">
            <p id="databaseGateMessage"><strong>The database is not connected.</strong> Your invoices, customers, items and settings are kept in CSV files on this computer. Until they are connected, nothing can be saved, so the app is locked.</p>
            <ol class="csv-help-steps">
              <li>Click Connect Database.</li>
              <li>In the folder window, choose your data folder. A new, empty folder is fine: the app creates its data files there.</li>
              <li>Allow the browser to edit the files when it asks.</li>
            </ol>
            @if (database.error()) { <div class="database-gate-notice" id="databaseGateNotice" role="status">{{ database.error() }}</div> }
            @if (error()) { <div class="csv-help-error" id="databaseGateError" role="alert">{{ error() }}</div> }
            @if (!canPick) { <div class="csv-help-error" id="databaseGateUnsupported" role="alert">This browser cannot open the CSV folder. Open the app in the latest Chrome or Edge.</div> }
          </div>
          <div class="modal-footer">
            @if (canPick) { <button type="button" class="btn btn-primary btn-lg" id="btnGateConnect" [disabled]="busy()" (click)="connect()">{{ busy() ? 'Connecting…' : 'Connect Database' }}</button> }
          </div>
        </div>
      </div>
    </div>
  `,
})
export class DatabaseGate {
  protected readonly database = inject(DatabaseService);
  protected readonly canPick = 'showDirectoryPicker' in window;
  protected readonly busy = signal(false);
  protected readonly error = signal('');

  protected async connect(): Promise<void> {
    this.busy.set(true);
    this.error.set('');
    try {
      if ((await this.database.reconnect()) === false) {
        this.error.set(this.database.error() || 'The database could not be connected. Choose your data folder (an empty folder is fine).');
      }
    } catch (error) {
      console.error('Could not connect the database.', error);
      this.error.set((error as Error).message || 'The database could not be connected.');
    } finally {
      this.busy.set(false);
    }
  }
}
