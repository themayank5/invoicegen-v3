import { addCustomer, removeCustomer, replaceCustomer, restoreCustomer } from './customer-changes';
import { saveCustomers } from './save-customers';
import { WritableFolder } from './writable-folder';
import { Customer, parseCustomers } from '../../domain/customers';

function memoryFolder(files: Record<string, string>): WritableFolder {
  return {
    async getFileHandle(name, options) {
      if (!(name in files)) {
        if (!options?.create) throw new DOMException('missing', 'NotFoundError');
        files[name] = '';
      }
      return {
        // like the browser, reading drops the byte order mark
        getFile: async () => ({ text: async () => files[name].replace(/^\uFEFF/, '') }),
        createWritable: async () => {
          let next = '';
          return { write: async (data) => { next += data; }, close: async () => { files[name] = next; }, abort: async () => undefined };
        },
      };
    },
  };
}

const START = '\uFEFFname,address,phone,email,gstin,active,price_list,contacts,shipping_addresses\r\n"Asha","Pune","","","","yes","retail","",""\r\n"Ravi","Delhi","","","","yes","retail","",""\r\n';
const meena: Customer = { name: 'Meena', billing: 'Agra, UP', phone: '', email: '', gstin: '', active: true, priceList: 'retail', contacts: [], shippingAddresses: [] };

describe('saving customers', () => {
  let files: Record<string, string>;
  let folder: WritableFolder;
  const names = () => parseCustomers(files['customers.csv']).map((c) => c.name);
  const current = (name: string) => parseCustomers(files['customers.csv']).find((c) => c.name === name)!;
  const log = () => files['audit-log.csv'].trim().split('\r\n').slice(1).map((line) => line.slice(line.indexOf(',') + 1));

  beforeEach(() => {
    files = { 'customers.csv': START };
    folder = memoryFolder(files);
  });

  it('adds, edits, deletes and restores, and logs each change', async () => {
    await saveCustomers(folder, addCustomer(meena));
    await saveCustomers(folder, replaceCustomer(current('Meena'), { ...current('Meena'), phone: '9876543210' }));
    const asha = current('Asha');
    await saveCustomers(folder, removeCustomer(asha));
    expect(names()).toEqual(['Ravi', 'Meena']);
    await saveCustomers(folder, restoreCustomer(asha, 0));
    expect(names()).toEqual(['Asha', 'Ravi', 'Meena']);
    expect(log()).toEqual([
      'Customer,Added,Meena,,,',
      'Customer,Edited,Meena,phone,,9876543210',
      'Customer,Deleted,Asha,,,',
      'Customer,Added,Asha,,,',
    ]);
    expect(files['audit-log.csv'].startsWith('\uFEFFtime,record_type')).toBe(true);
  });

  it('keeps a change made to the file by someone else', async () => {
    const asha = current('Asha');
    files['customers.csv'] += '"Kiran","Goa","","","","yes","retail","",""\r\n';
    await saveCustomers(folder, removeCustomer(asha));
    expect(names()).toEqual(['Ravi', 'Kiran']);
  });

  it('refuses to edit a customer that changed meanwhile', async () => {
    const asha = current('Asha');
    files['customers.csv'] = files['customers.csv'].replace('Pune', 'Nashik');
    await expect(saveCustomers(folder, removeCustomer(asha))).rejects.toThrow(/changed or deleted elsewhere/);
    expect(names()).toEqual(['Asha', 'Ravi']);
  });

  it('refuses a duplicate', async () => {
    await expect(saveCustomers(folder, addCustomer(current('Asha')))).rejects.toThrow(/already in the customer list/);
    expect(files['customers.csv']).toBe(START);
  });

  it.each([
    ['an unknown column', 'name,address,birthday\r\n"Asha","Pune","1 May"\r\n'],
    ['a row without an address', 'name,address\r\n"Asha","Pune"\r\n"Ravi",""\r\n'],
  ])('does not rewrite a file with %s', async (_what, text) => {
    files['customers.csv'] = text;
    await expect(saveCustomers(folder, addCustomer(meena))).rejects.toThrow(/would lose data/);
    expect(files['customers.csv']).toBe(text);
  });
});
