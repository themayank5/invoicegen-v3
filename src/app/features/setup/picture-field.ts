import { Component, DestroyRef, computed, inject, input, signal } from '@angular/core';

/** What was done to a picture in the form: a new file, or Remove. */
export interface PictureEdit { file: File | null; removed: boolean }

/** Logo or signature: preview, Upload or Replace, and Remove when one is set. */
@Component({
  selector: 'app-picture-field',
  host: { style: 'display: contents' },
  template: `
    @if (name() === 'logo') { <div class="profile-drawer-divider" aria-hidden="true"></div> }
    <div class="customer-drawer-field picture-field" [attr.data-field]="name()"><span class="customer-drawer-label">{{ label() }}</span>
      <div class="picture-field-row">
        <div class="picture-preview" [class.is-empty]="!shown()">
          @if (shown()) { <img [src]="shown()" alt=""> } @else { <span>{{ removed() ? 'Removed' : 'None' }}</span> }
        </div>
        <div class="picture-field-controls">
          <div class="upload-field">
            <label class="btn btn-outline-primary upload-btn"><input #box type="file" class="upload-input" accept="image/*" [name]="name()" title="Choose an image file" (change)="pick(box)">
              <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V4"/><path d="M7 9l5-5 5 5"/><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/></svg><span>{{ current() ? 'Replace' : 'Upload' }}</span></label>
            @if (current()) { <button type="button" class="btn btn-outline-danger upload-remove" (click)="remove(box)">Remove</button> }
          </div>
          <span class="upload-hint">{{ removed() ? 'Removed when you save' : 'PNG or JPG, up to 10 MB' }}</span>
        </div>
      </div>
    </div>
  `,
})
export class PictureField {
  readonly name = input.required<'logo' | 'sig'>();
  readonly label = input.required<string>();
  /** The picture already saved, ready for an <img>. */
  readonly current = input('');

  readonly file = signal<File | null>(null);
  readonly removed = signal(false);
  private readonly preview = signal('');
  protected readonly shown = computed(() => (this.removed() ? '' : this.preview() || this.current()));

  constructor() {
    inject(DestroyRef).onDestroy(() => URL.revokeObjectURL(this.preview()));
  }

  edit(): PictureEdit {
    return { file: this.file(), removed: this.removed() };
  }

  protected pick(box: HTMLInputElement): void {
    const file = box.files?.[0];
    if (!file) return;
    this.file.set(file);
    this.removed.set(false);
    URL.revokeObjectURL(this.preview());
    this.preview.set(/^image\//.test(file.type) ? URL.createObjectURL(file) : '');
  }

  protected remove(box: HTMLInputElement): void {
    box.value = '';
    this.file.set(null);
    this.preview.set('');
    this.removed.set(true);
  }
}
