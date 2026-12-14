import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { App } from './app';
import { appConfig } from './app.config';
import { routes } from './app.routes';

describe('website', () => {
  beforeEach(() => TestBed.configureTestingModule({ imports: [App], providers: appConfig.providers }));

  it('has a link to the app and every page has one heading', async () => {
    const fixture = TestBed.createComponent(App);
    const router = TestBed.inject(Router);
    const paths = routes.filter((route) => route.loadComponent).map((route) => route.path!);
    expect(paths.length).toBe(10); // the nine pages and "not found"

    for (const path of paths) {
      await router.navigateByUrl(`/${path}`);
      await fixture.whenStable();
      const page = fixture.nativeElement as HTMLElement;
      expect(page.querySelectorAll('main h1').length, path || 'home').toBe(1);
      expect(page.querySelector('header a.btn-primary')?.textContent).toBe('Try it for free');
    }
  });
});
