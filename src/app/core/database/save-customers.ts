import { Customer, customersCsv, customersSaveRisk, parseCustomers } from '../../domain/customers';
import { saveRecords } from './save-records';
import { WritableFolder } from './writable-folder';

export type CustomerChange = (current: Customer[]) => Customer[];

export const saveCustomers = (folder: WritableFolder, change: CustomerChange): Promise<Customer[]> =>
  saveRecords(folder, {
    file: 'customers.csv',
    kind: 'Customer',
    parse: parseCustomers,
    write: customersCsv,
    risk: customersSaveRisk,
    key: (c) => `${c.name.toLowerCase()}|${c.gstin.toUpperCase()}`,
    label: (c) => c.name || '(no name)',
  }, change);
