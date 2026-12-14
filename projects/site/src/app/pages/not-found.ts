import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'app-not-found',
  imports: [RouterLink],
  template: `<section class="container narrow page py-5"><h1 class="fw-bold mb-3">Page not found</h1><p>This page does not exist. <a routerLink="/">Go to the home page</a>.</p></section>`,
})
export class NotFound {}
