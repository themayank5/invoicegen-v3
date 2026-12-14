import { Component } from '@angular/core';
import { Fill } from '../shared/fill';
import { INFO } from '../site-info';

@Component({ selector: 'app-data-security', imports: [Fill], templateUrl: './data-security.html' })
export class DataSecurity {
  protected readonly info = INFO;
}
