/** Amounts in words, as printed on an invoice, in English and in Hindi. */
import { round2 } from './invoice-calc';

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
const two = (n: number) => (n < 20 ? ONES[n] : TENS[Math.floor(n / 10)] + (n % 10 ? '-' + ONES[n % 10] : ''));
const three = (n: number) => {
  const h = Math.floor(n / 100), r = n % 100;
  return (h ? ONES[h] + ' Hundred' + (r ? ' And ' : '') : '') + (r ? two(r) : '');
};

function words(n: number): string {
  if (!n) return 'Zero';
  const parts: string[] = [], cr = Math.floor(n / 1e7), la = Math.floor((n % 1e7) / 1e5), th = Math.floor((n % 1e5) / 1e3), rest = n % 1e3;
  if (cr) parts.push(words(cr) + ' Crore');
  if (la) parts.push(two(la) + ' Lakh');
  if (th) parts.push(two(th) + ' Thousand');
  if (rest) parts.push((parts.length && rest < 100 ? 'And ' : '') + three(rest));
  return parts.join(' ');
}

const HI_NUM = ['शून्य', 'एक', 'दो', 'तीन', 'चार', 'पाँच', 'छह', 'सात', 'आठ', 'नौ', 'दस', 'ग्यारह', 'बारह', 'तेरह', 'चौदह', 'पंद्रह', 'सोलह', 'सत्रह', 'अठारह', 'उन्नीस',
  'बीस', 'इक्कीस', 'बाईस', 'तेईस', 'चौबीस', 'पच्चीस', 'छब्बीस', 'सत्ताईस', 'अट्ठाईस', 'उनतीस',
  'तीस', 'इकतीस', 'बत्तीस', 'तैंतीस', 'चौंतीस', 'पैंतीस', 'छत्तीस', 'सैंतीस', 'अड़तीस', 'उनतालीस',
  'चालीस', 'इकतालीस', 'बयालीस', 'तैंतालीस', 'चौवालीस', 'पैंतालीस', 'छियालीस', 'सैंतालीस', 'अड़तालीस', 'उनचास',
  'पचास', 'इक्यावन', 'बावन', 'तिरपन', 'चौवन', 'पचपन', 'छप्पन', 'सत्तावन', 'अट्ठावन', 'उनसठ',
  'साठ', 'इकसठ', 'बासठ', 'तिरसठ', 'चौंसठ', 'पैंसठ', 'छियासठ', 'सड़सठ', 'अड़सठ', 'उनहत्तर',
  'सत्तर', 'इकहत्तर', 'बहत्तर', 'तिहत्तर', 'चौहत्तर', 'पचहत्तर', 'छिहत्तर', 'सतहत्तर', 'अठहत्तर', 'उनासी',
  'अस्सी', 'इक्यासी', 'बयासी', 'तिरासी', 'चौरासी', 'पचासी', 'छियासी', 'सत्तासी', 'अट्ठासी', 'नवासी',
  'नब्बे', 'इक्यानवे', 'बानवे', 'तिरानवे', 'चौरानवे', 'पंचानवे', 'छियानवे', 'सत्तानवे', 'अट्ठानवे', 'निन्यानवे'];

function hiWords(n: number): string {
  if (!n) return HI_NUM[0];
  const parts: string[] = [], crore = Math.floor(n / 1e7), lakh = Math.floor((n % 1e7) / 1e5), thousand = Math.floor((n % 1e5) / 1e3), rest = n % 1e3;
  if (crore) parts.push(`${hiWords(crore)} करोड़`);
  if (lakh) parts.push(`${HI_NUM[lakh]} लाख`);
  if (thousand) parts.push(`${HI_NUM[thousand]} हज़ार`);
  if (rest) parts.push([Math.floor(rest / 100) ? `${HI_NUM[Math.floor(rest / 100)]} सौ` : '', rest % 100 ? HI_NUM[rest % 100] : ''].filter(Boolean).join(' '));
  return parts.join(' ');
}

/** e.g. 947.50 becomes "INR Nine Hundred And Forty-Seven Rupees And Fifty Paise Only." */
export function totalWords(value: number, language: string = 'en'): string {
  const t = round2(Math.abs(Number(value) || 0));
  const r = Math.floor(t), paise = Math.round((t - r) * 100);
  if (language === 'hi') return `${hiWords(r)} रुपये${paise ? ` और ${HI_NUM[paise]} पैसे` : ''} केवल।`;
  return 'INR ' + words(r) + (r === 1 ? ' Rupee' : ' Rupees') + (paise ? ' And ' + two(paise) + (paise === 1 ? ' Paisa' : ' Paise') : '') + ' Only.';
}
