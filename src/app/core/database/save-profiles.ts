import { Bank, Seller, TermsSet, banksCsv, profilesSaveRisk, sellersCsv, termsCsv } from '../../domain/profiles';
import { ProfileKind, ProfileOf, profileTitle, readProfileImport } from '../../domain/profile-rules';
import { PictureFolder, storePicture } from './image-assets';
import { saveRecords } from './save-records';
import { WritableFolder } from './writable-folder';

export type ProfileChange<K extends ProfileKind> = (current: ProfileOf[K][]) => ProfileOf[K][];

// the name in the edit log, as the original app writes it
const logKey = (p: Partial<Seller & Bank & TermsSet>) => String(p.name || p.profileName || p.bank || '').toLowerCase();
const logLabel = (p: Partial<Seller & Bank & TermsSet>) => p.name || p.profileName || p.bank || '(no name)';

export async function saveProfiles<K extends ProfileKind>(folder: WritableFolder, kind: K, change: ProfileChange<K>): Promise<ProfileOf[K][]> {
  const files = {
    seller: { kind: 'Seller profile', parse: (text: string) => readProfileImport('seller', text), write: sellersCsv },
    bank: { kind: 'Bank profile', parse: (text: string) => readProfileImport('bank', text), write: banksCsv },
    terms: { kind: 'Terms profile', parse: (text: string) => readProfileImport('terms', text), write: termsCsv },
  };
  const spec = files[kind] as unknown as { kind: string; parse(text: string): ProfileOf[K][]; write(list: ProfileOf[K][]): string };
  let apply: ProfileChange<K> = change;
  if (kind === 'seller') {
    // new pictures are written as files first, so the CSV holds only their references
    const current = readProfileImport('seller', await (await (await folder.getFileHandle('seller.csv')).getFile()).text());
    const next = (change as unknown as ProfileChange<'seller'>)(current);
    for (const seller of next) {
      seller.logo = await storePicture(folder as unknown as PictureFolder, seller.logo);
      seller.sig = await storePicture(folder as unknown as PictureFolder, seller.sig);
    }
    apply = (() => next) as unknown as ProfileChange<K>;
  }
  return saveRecords(folder, {
    file: `${kind}.csv`,
    ...spec,
    risk: (text) => profilesSaveRisk(kind, text),
    key: (p) => logKey(p as object),
    label: (p) => logLabel(p as object),
  }, apply);
}
