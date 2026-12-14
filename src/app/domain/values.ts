/** Small conversions shared by the file formats. */

export const money2 = (value: unknown): number => Math.round((Number(value) || 0) * 100) / 100;

export const isYes = (value: unknown): boolean => /^(yes|true|1)$/i.test(String(value ?? '').trim());

export const isNotNo = (value: unknown): boolean => !/^(false|no|0|inactive)$/i.test(String(value ?? '').trim());

export const newRecordId = (prefix: string): string =>
  `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();

/** A JSON array kept inside one CSV cell. Anything unreadable counts as an empty list. */
export function jsonList<T = unknown>(value: unknown): T[] {
  if (Array.isArray(value)) return value as T[];
  try {
    const parsed: unknown = JSON.parse(String(value || '[]'));
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

export const STATES: readonly (readonly [string, string])[] = [['01', 'Jammu & Kashmir'], ['02', 'Himachal Pradesh'], ['03', 'Punjab'], ['04', 'Chandigarh'], ['05', 'Uttarakhand'], ['06', 'Haryana'], ['07', 'Delhi'], ['08', 'Rajasthan'], ['09', 'Uttar Pradesh'], ['10', 'Bihar'], ['11', 'Sikkim'], ['12', 'Arunachal Pradesh'], ['13', 'Nagaland'], ['14', 'Manipur'], ['15', 'Mizoram'], ['16', 'Tripura'], ['17', 'Meghalaya'], ['18', 'Assam'], ['19', 'West Bengal'], ['20', 'Jharkhand'], ['21', 'Odisha'], ['22', 'Chhattisgarh'], ['23', 'Madhya Pradesh'], ['24', 'Gujarat'], ['26', 'Dadra & Nagar Haveli and Daman & Diu'], ['27', 'Maharashtra'], ['29', 'Karnataka'], ['30', 'Goa'], ['31', 'Lakshadweep'], ['32', 'Kerala'], ['33', 'Tamil Nadu'], ['34', 'Puducherry'], ['35', 'Andaman & Nicobar'], ['36', 'Telangana'], ['37', 'Andhra Pradesh'], ['38', 'Ladakh']];

/** Accepts "29", "29-Karnataka" or "Karnataka" and gives the state code. */
export function normalizeState(value: unknown): string {
  const state = String(value || '').trim();
  if (!state) return '';
  const code = state.match(/^(\d{2})/);
  if (code && STATES.some(([stateCode]) => stateCode === code[1])) return code[1];
  return STATES.find(([, name]) => name.toLowerCase() === state.toLowerCase())?.[0] || state;
}

/** The state names as the original shows them in Hindi. */
export const HINDI_STATES: Record<string, string> = {
  'Jammu & Kashmir': 'जम्मू और कश्मीर', 'Himachal Pradesh': 'हिमाचल प्रदेश', 'Punjab': 'पंजाब', 'Chandigarh': 'चंडीगढ़',
  'Uttarakhand': 'उत्तराखंड', 'Haryana': 'हरियाणा', 'Delhi': 'दिल्ली', 'Rajasthan': 'राजस्थान', 'Uttar Pradesh': 'उत्तर प्रदेश',
  'Bihar': 'बिहार', 'Sikkim': 'सिक्किम', 'Arunachal Pradesh': 'अरुणाचल प्रदेश', 'Nagaland': 'नागालैंड', 'Manipur': 'मणिपुर',
  'Mizoram': 'मिज़ोरम', 'Tripura': 'त्रिपुरा', 'Meghalaya': 'मेघालय', 'Assam': 'असम', 'West Bengal': 'पश्चिम बंगाल',
  'Jharkhand': 'झारखंड', 'Odisha': 'ओडिशा', 'Chhattisgarh': 'छत्तीसगढ़', 'Madhya Pradesh': 'मध्य प्रदेश', 'Gujarat': 'गुजरात',
  'Dadra & Nagar Haveli and Daman & Diu': 'दादरा और नगर हवेली तथा दमन और दीव', 'Maharashtra': 'महाराष्ट्र', 'Karnataka': 'कर्नाटक',
  'Goa': 'गोवा', 'Lakshadweep': 'लक्षद्वीप', 'Kerala': 'केरल', 'Tamil Nadu': 'तमिलनाडु', 'Puducherry': 'पुदुच्चेरी',
  'Andaman & Nicobar': 'अंडमान और निकोबार', 'Telangana': 'तेलंगाना', 'Andhra Pradesh': 'आंध्र प्रदेश', 'Ladakh': 'लद्दाख'
};
