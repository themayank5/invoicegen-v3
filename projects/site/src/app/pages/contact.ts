import { Component } from '@angular/core';
import { Fill } from '../shared/fill';
import { INFO } from '../site-info';

@Component({ selector: 'app-contact', imports: [Fill], templateUrl: './contact.html' })
export class Contact {
  protected readonly info = INFO;
}
