import { Component, ElementRef, input, output, signal, viewChild } from '@angular/core';

/** "or — import many at once", at the bottom of an Add drawer. Same markup as openEditor in the original app.js. */
@Component({
  selector: 'app-csv-import',
  host: { class: 'csv-import-callout', style: 'display: block' },
  template: `
    <div class="csv-or"><span>or</span></div>
    <button type="button" class="csv-import-card" aria-controls="dashboardCsvImport" [attr.aria-expanded]="open()" (click)="toggle()">
      <span class="csv-import-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M8.5 12h7M8.5 15.5h7M12 12v7"/></svg></span>
      <span class="csv-import-text"><b>Import many {{ noun() }} at once</b><small>Have a list in Excel or Google Sheets? Fill our ready-made CSV template and upload it. No typing one by one.</small></span>
      <span class="csv-import-chev" aria-hidden="true">▾</span>
    </button>
    <div #panel id="dashboardCsvImport" class="dashboard-csv-import" [hidden]="!open()">
      <div class="customer-import-controls">
        <div class="customer-import-heading">
          <div><strong>Import {{ noun() }} from another CSV</strong><div class="form-text">{{ help() }}</div></div>
          <button class="btn btn-sm btn-outline-secondary" type="button" (click)="template.emit()">Download CSV template</button>
        </div>
        <label class="upload-drop" [class.is-over]="dragging()" (dragover)="$event.preventDefault(); dragging.set(true)" (dragleave)="dragging.set(false)" (drop)="onDrop($event)">
          <input type="file" class="upload-input" accept=".csv,text/csv" [title]="pickTitle()" (change)="onPick($event)">
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V4"/><path d="M7 9l5-5 5 5"/><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/></svg><strong>Choose a CSV file</strong><span>or drop it here</span>
        </label>
      </div>
    </div>
  `,
})
export class CsvImport {
  /** "customers" or "items". */
  readonly noun = input.required<string>();
  readonly help = input.required<string>();
  readonly pickTitle = input.required<string>();
  readonly template = output<void>();
  readonly file = output<File>();

  private readonly panel = viewChild.required<ElementRef<HTMLElement>>('panel');
  protected readonly open = signal(false);
  protected readonly dragging = signal(false);

  protected toggle(): void {
    this.open.update((open) => !open);
    if (this.open()) requestAnimationFrame(() => this.panel().nativeElement.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
  }

  protected onDrop(event: DragEvent): void {
    event.preventDefault();
    this.dragging.set(false);
    const file = event.dataTransfer?.files[0];
    if (file) this.file.emit(file);
  }

  protected onPick(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (file) this.file.emit(file);
    input.value = ''; // so the same file can be picked again
  }
}
