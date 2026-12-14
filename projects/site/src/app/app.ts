import { ViewportScroller } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { Meta } from '@angular/platform-browser';
import { ActivatedRouteSnapshot, NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';
import { Fill } from './shared/fill';
import { SiteLanguage } from './site-language';
import { INFO } from './site-info';

type Link = [path: string, text: string];

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, Fill],
  templateUrl: './app.html',
})
export class App {
  protected readonly info = INFO;
  protected readonly menuOpen = signal(false);
  protected readonly language = inject(SiteLanguage);
  protected readonly onHome = signal(true); // the only page with a Hindi version
  protected readonly year = 2026;

  protected readonly menu: Link[] = [
    ['/', 'Home'], ['/pricing', 'Pricing'], ['/data-security', 'Data Security'], ['/about', 'About Us'], ['/contact', 'Contact Us'],
  ];
  protected readonly product: Link[] = [['/', 'Home'], ['/pricing', 'Pricing'], ['/about', 'About Us'], ['/contact', 'Contact Us']];
  protected readonly data: Link[] = [['/data-security', 'Data Security'], ['/data-retention', 'Data Retention & Export']];
  protected readonly legal: Link[] = [['/privacy', 'Privacy Policy'], ['/terms', 'Terms of Service'], ['/refund', 'Refund & Cancellation Policy']];

  constructor() {
    const router = inject(Router);
    const meta = inject(Meta);
    inject(ViewportScroller).setOffset([0, 84]); // a linked heading stops below the top bar
    router.events.pipe(filter((event) => event instanceof NavigationEnd)).subscribe(() => {
      let route: ActivatedRouteSnapshot = router.routerState.snapshot.root;
      while (route.firstChild) route = route.firstChild;
      meta.updateTag({ name: 'description', content: route.data['description'] ?? '' });
      this.menuOpen.set(false);
      this.onHome.set(router.url.split(/[?#]/)[0] === '/');
    });
  }
}
