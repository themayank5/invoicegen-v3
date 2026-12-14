import { DOCUMENT } from '@angular/common';
import { Component, DestroyRef, afterNextRender, computed, inject, signal } from '@angular/core';
import { INFO } from '../site-info';
import { SiteLanguage } from '../site-language';
import { TEXT } from './home-text';

/** The original guide page (index.html), laid out with Bootstrap. */
@Component({
  selector: 'app-home',
  templateUrl: './home.html',
})
export class Home {
  protected readonly info = INFO;
  private readonly language = inject(SiteLanguage);
  protected readonly t = computed(() => TEXT[this.language.code()]);
  protected readonly installAsked = signal(false);
  protected readonly openQuestion = signal(1);
  protected readonly questions = [
    { n: 1, q: 'q1', a: 'g1' }, { n: 2, q: 'q2', a: 'g2' }, { n: 3, q: 'q3', a: 'g3' },
    { n: 4, q: 'q4', a: 'g4' }, { n: 5, q: 'q5', a: 'g5' }, { n: 6, q: 'q6', a: 'g6' },
  ] as const;
  private readonly document = inject(DOCUMENT);

  constructor() {
    afterNextRender(() => this.language.restore());
    inject(DestroyRef).onDestroy(() => this.language.leave());
  }

  protected install(): void {
    this.installAsked.set(true);
    this.document.defaultView?.scrollTo({ top: 0, behavior: 'smooth' });
  }
}
