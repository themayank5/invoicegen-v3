/** Remembers the chosen folder in the browser, so it can be reconnected on the next visit. */
const DATABASE = 'invoicegen-ng';
const STORE = 'folders';
const KEY = 'data';
const BACKUP = 'backup';

function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DATABASE, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const database = open.result;
      const transaction = database.transaction(STORE, mode);
      const request = work(transaction.objectStore(STORE));
      transaction.oncomplete = () => {
        database.close();
        resolve(request.result as T);
      };
      transaction.onabort = () => {
        database.close();
        reject(transaction.error);
      };
    };
  });
}

export const savedFolder = () => run<FileSystemDirectoryHandle | undefined>('readonly', (store) => store.get(KEY));
export const rememberFolder = (folder: FileSystemDirectoryHandle) => run<void>('readwrite', (store) => store.put(folder, KEY));
export const forgetFolder = () => run<void>('readwrite', (store) => store.delete(KEY));

/** The second folder that automatic backup copies go into. */
export const savedBackupFolder = () => run<FileSystemDirectoryHandle | undefined>('readonly', (store) => store.get(BACKUP));
export const rememberBackupFolder = (folder: FileSystemDirectoryHandle) => run<void>('readwrite', (store) => store.put(folder, BACKUP));
export const forgetBackupFolder = () => run<void>('readwrite', (store) => store.delete(BACKUP));
