/**
 * Translates the screens in place, the way the original i18n.js does: the English text on the page is looked up in a
 * dictionary, and anything not in it (your own customer names, for example) is left as typed.
 */
export type Lookup = (english: string) => string | null;

const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'CODE', 'KBD', 'NOSCRIPT']);
const ATTRS = ['placeholder', 'title', 'aria-label'];
const WITH_ATTRS = '[placeholder], [title], [aria-label]';

type SavedText = { english: string; hindi: string; lead: string; tail: string };
type SavedAttrs = Record<string, { english: string; hindi: string }>;

/** The printed invoice keeps the language it was made in; only its on-screen controls follow the screens. */
const insideDocument = (element: Element): boolean => !!element.closest('.sheet') && !element.closest('.no-print');

export class Translator {
  private readonly texts = new WeakMap<Node, SavedText>();
  private readonly attrs = new WeakMap<Element, SavedAttrs>();
  private readonly observer: MutationObserver;
  private lookup: Lookup | null = null;

  constructor(private readonly root: HTMLElement) {
    this.observer = new MutationObserver((mutations) => {
      const pending = new Set<Node>();
      for (const m of mutations) {
        if (m.type === 'childList') m.addedNodes.forEach((node) => pending.add(node));
        else pending.add(m.target);
      }
      pending.forEach((node) => {
        if (node.isConnected) this.translate(node);
      });
      this.observer.takeRecords(); // our own changes are not new text
    });
  }

  start(lookup: Lookup): void {
    this.lookup = lookup;
    this.translate(this.root);
    this.observer.observe(this.root, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  }

  /** Back to English: puts every translated piece of text back. */
  stop(): void {
    this.observer.disconnect();
    this.lookup = null;
    const walker = document.createTreeWalker(this.root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const saved = this.texts.get(node);
      if (saved && node.nodeValue === saved.hindi) node.nodeValue = saved.lead + saved.english + saved.tail;
    }
    this.root.querySelectorAll(WITH_ATTRS).forEach((element) => {
      for (const [attr, value] of Object.entries(this.attrs.get(element) ?? {})) {
        if (element.getAttribute(attr) === value.hindi) element.setAttribute(attr, value.english);
      }
    });
  }

  private translate(node: Node): void {
    if (node.nodeType === Node.TEXT_NODE) return this.text(node);
    if (!(node instanceof Element)) return;
    this.attributes(node);
    node.querySelectorAll(WITH_ATTRS).forEach((element) => this.attributes(element));
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    const nodes: Node[] = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach((n) => this.text(n));
  }

  private text(node: Node): void {
    const parent = node.parentElement;
    if (!parent || SKIP_TAGS.has(parent.tagName) || insideDocument(parent)) return;
    const raw = node.nodeValue ?? '';
    const trimmed = raw.trim();
    if (!trimmed) return;
    const known = this.texts.get(node);
    const before = known && raw === known.hindi ? known : null;
    const english = before ? before.english : trimmed;
    const hindi = this.lookup!(english);
    if (hindi === null) return;
    // the spaces come from the English original, never from translated text (they would grow on every pass)
    const lead = before ? before.lead : raw.match(/^\s*/)![0];
    const tail = before ? before.tail : raw.match(/\s*$/)![0];
    const translated = lead + hindi.trim() + tail;
    if (node.nodeValue !== translated) node.nodeValue = translated;
    this.texts.set(node, { english, hindi: translated, lead, tail });
  }

  private attributes(element: Element): void {
    if ((SKIP_TAGS.has(element.tagName) && element.tagName !== 'TEXTAREA') || insideDocument(element)) return;
    for (const attr of ATTRS) {
      const current = element.getAttribute(attr);
      if (current === null) continue;
      const saved = this.attrs.get(element) ?? {};
      const english = saved[attr] && current === saved[attr].hindi ? saved[attr].english : current;
      const hindi = this.lookup!(english.trim());
      if (hindi === null) continue;
      if (current !== hindi) element.setAttribute(attr, hindi);
      saved[attr] = { english, hindi };
      this.attrs.set(element, saved);
    }
  }
}
