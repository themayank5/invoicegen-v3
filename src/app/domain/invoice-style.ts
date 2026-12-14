/**
 * How an invoice looks: the five templates, their options and the paper sizes.
 * The same values as the original app, and the same browser key.
 */
export const TEMPLATE_KEY = 'gst_invoice_templates_v1';

export const TEMPLATES = ['classic', 'modern', 'elegant', 'minimal', 'corporate'] as const;
export type Template = (typeof TEMPLATES)[number];

const DEFAULT_ACCENT: Record<Template, string> = { classic: '#000000', modern: '#2563eb', elegant: '#0f766e', minimal: '#be123c', corporate: '#1e3a8a' };
const DEFAULT_LOGO: Record<Template, 'left' | 'right'> = { classic: 'right', modern: 'left', elegant: 'left', minimal: 'left', corporate: 'left' };
const DEFAULT_OPTIONS = { showLogo: true, compact: false, fontSize: 'md', logoPosition: 'right', showBank: true, showQr: true, showSignature: true, showTerms: true };

export interface InvoiceStyle {
  template: Template; accent: string; showLogo: boolean; compact: boolean; fontSize: 'sm' | 'md' | 'lg'; logoPosition: 'left' | 'right';
  showBank: boolean; showQr: boolean; showSignature: boolean; showTerms: boolean;
}

/** A complete, valid style. Invoices saved before templates existed become Classic. */
export function normalizeStyle(raw: Record<string, any> = {}): InvoiceStyle {
  const template: Template = TEMPLATES.includes(raw['template']) ? raw['template'] : 'classic';
  return {
    ...DEFAULT_OPTIONS, ...raw, template,
    accent: /^#[0-9a-f]{6}$/i.test(raw['accent'] || '') ? raw['accent'] : DEFAULT_ACCENT[template],
    showLogo: raw['showLogo'] !== false,
    compact: raw['compact'] === true,
    fontSize: ['sm', 'md', 'lg'].includes(raw['fontSize']) ? raw['fontSize'] : 'md',
    logoPosition: ['left', 'right'].includes(raw['logoPosition']) ? raw['logoPosition'] : DEFAULT_LOGO[template],
  } as InvoiceStyle;
}

/** Colour variables as plain hex values (print and PDF capture render these reliably). */
export function accentVars(hex: string): string {
  const n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  const tint = (amount: number) => [r, g, b].map((v) => Math.round(v + (255 - v) * amount).toString(16).padStart(2, '0')).join('');
  const light = (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.62;
  return `--inv-accent:${hex};--inv-accent-soft:#${tint(0.92)};--inv-accent-line:#${tint(0.7)};--inv-accent-text:${light ? '#111827' : '#ffffff'}`;
}

/* ---------- paper sizes ---------- */
export interface Paper { label: string; w: number; h?: number; margin?: string; printable?: number; receipt?: boolean }
export const PAPERS: Record<string, Paper> = {
  a4: { label: 'A4 (full page)', w: 210, h: 297, margin: '8mm 2mm 12mm 2mm', printable: 277 },
  a4half: { label: 'A4 half page', w: 210, h: 148.5, margin: '4mm 4mm 5mm 4mm', printable: 138 },
  a5: { label: 'A5', w: 148, h: 210, margin: '6mm 3mm 8mm 3mm', printable: 194 },
  thermal80: { label: 'Thermal 80 mm', w: 80, receipt: true },
  thermal58: { label: 'Thermal 58 mm', w: 58, receipt: true },
};

/* ---------- what was chosen on the Invoice Templates page ---------- */
export interface TemplateSettings {
  defaultTemplate: Template;
  paper: string;
  /** Changes made to a template, kept by template. */
  options: Record<string, Record<string, unknown> | undefined>;
}

export function readTemplates(raw: unknown): TemplateSettings {
  const saved = (raw && typeof raw === 'object' ? raw : {}) as Record<string, any>;
  return {
    defaultTemplate: TEMPLATES.includes(saved['defaultTemplate']) ? saved['defaultTemplate'] : 'classic',
    paper: PAPERS[saved['paper']] ? saved['paper'] : 'a4',
    options: saved['options'] && typeof saved['options'] === 'object' ? saved['options'] : {},
  };
}

/** A template with the changes saved for it. */
export const templateStyle = (settings: TemplateSettings, template: Template): InvoiceStyle =>
  normalizeStyle({ ...settings.options[template], template });
