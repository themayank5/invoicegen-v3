import { Component, DestroyRef, inject, input, output, signal } from '@angular/core';
import { DatabaseService } from '../core/database/database.service';

import type { DatabaseDialog } from './database-dialog';

/** The two windows of the Database menu: how to connect, and "Disconnect database?". */
@Component({
  selector: 'app-database-dialogs',
  host: { '(document:keydown.escape)': 'closed.emit()', style: 'display: contents' },
  template: `
    <div class="modal-backdrop fade show"></div>
    @if (open() === 'help') {
      <div class="modal fade show d-block no-print" id="csvHelpModal" tabindex="-1" role="dialog" aria-modal="true" aria-labelledby="csvHelpTitle" (click)="outside($event)">
        <div class="modal-dialog modal-dialog-centered">
          <div class="modal-content">
            <div class="modal-header">
              <h5 class="modal-title" id="csvHelpTitle">Connect all app CSV files</h5>
              <button type="button" class="btn-close" aria-label="Close" (click)="closed.emit()"></button>
            </div>
            <div class="modal-body">
              <p id="csvHelpMessage">Choose the folder that holds your data. Everything you save is written to files in that folder, on your computer.</p>
              <ol class="csv-help-steps">
                <li>In the folder picker, find the folder where you saved this invoice app. It is the folder that contains <code>index.html</code>.</li>
                <li>Open its <code>csv</code> subfolder.</li>
                <li id="csvHelpFinalStep">Select your data folder. An empty folder is fine: the app creates the six data files in it.</li>
              </ol>
              <div class="csv-help-path">
                <span>Expected location</span>
                <code>folder containing index.html &gt; csv &gt; <span id="csvHelpPathFilename">customers.csv, items.csv, seller.csv, bank.csv, terms.csv, invoices.csv</span></code>
              </div>
              @if (!canPick) {
                <div class="csv-help-error" id="csvHelpError" role="alert">CSV file access is not supported in this browser. Open this app in the latest Chrome or Edge.</div>
              } @else if (error()) {
                <div class="csv-help-error" id="csvHelpError" role="alert">{{ error() }}</div>
              }
            </div>
            <div class="modal-footer">
              <button type="button" class="btn btn-outline-secondary" (click)="closed.emit()">Cancel</button>
              <button type="button" class="btn btn-primary" id="csvHelpChooseButton" [disabled]="!canPick" (click)="connect()">{{ canPick ? 'Choose data folder' : 'File access unavailable' }}</button>
            </div>
          </div>
        </div>
      </div>
    } @else {
      <div class="modal fade show d-block no-print" id="disconnectDatabaseModal" tabindex="-1" role="dialog" aria-modal="true" aria-labelledby="disconnectDatabaseTitle" (click)="outside($event)">
        <div class="modal-dialog modal-dialog-centered">
          <div class="modal-content">
            <div class="modal-header">
              <h5 class="modal-title" id="disconnectDatabaseTitle">Disconnect database?</h5>
              <button type="button" class="btn-close" aria-label="Close" (click)="closed.emit()"></button>
            </div>
            <div class="modal-body">
              This disconnects the app from the CSV files. Your invoice and saved details will remain unchanged, and the CSV files will not be modified.
            </div>
            <div class="modal-footer">
              <button type="button" class="btn btn-outline-secondary" (click)="closed.emit()">Cancel</button>
              <button type="button" class="btn btn-danger" id="btnConfirmDisconnectDatabase" (click)="disconnect()">Disconnect Database</button>
            </div>
          </div>
        </div>
      </div>
    }
  `,
})
export class DatabaseDialogs {
  readonly open = input.required<DatabaseDialog>();
  readonly closed = output<void>();

  private readonly database = inject(DatabaseService);
  protected readonly canPick = 'showDirectoryPicker' in window;
  protected readonly error = signal('');

  constructor() {
    // the page behind a window does not scroll
    const body = document.body.style;
    body.overflow = 'hidden';
    inject(DestroyRef).onDestroy(() => (body.overflow = ''));
  }

  protected outside(event: Event): void {
    if (event.target === event.currentTarget) this.closed.emit();
  }

  protected async connect(): Promise<void> {
    this.error.set('');
    const ok = await this.database.choose();
    if (ok) this.closed.emit();
    else if (ok === false) this.error.set(this.database.error());
  }

  protected disconnect(): void {
    this.closed.emit();
    void this.database.disconnect();
  }
}
