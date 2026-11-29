import { parseHTML } from 'linkedom';
import { DomainError } from './errors';

const ELEMENT = 1;
const TEXT = 3;

export function parseDocument(html: string): Document {
  return parseHTML(html).document;
}

export function serializeDocument(doc: Document): string {
  return doc.toString();
}

/** Parses an HTML snippet into a detached holder element owned by `doc`. */
export function parseFragment(doc: Document, html: string): HTMLElement {
  const holder = doc.createElement('div');
  holder.innerHTML = html;
  return holder;
}

/** The element itself (when it has the attribute) followed by its descendants that have it. */
export function withAttribute(root: Element | Document, attr: string): Element[] {
  const found = Array.from(root.querySelectorAll(`[${attr}]`));
  if (root.nodeType === ELEMENT && (root as Element).hasAttribute(attr)) found.unshift(root as Element);
  return found;
}

export function findById(root: Document | Element, id: string): Element | null {
  return withAttribute(root, 'data-id').find((el) => el.getAttribute('data-id') === id) ?? null;
}

export function requireById(doc: Document, id: string): Element {
  const el = findById(doc, id);
  if (!el) throw new DomainError('VALIDATION', `Không tìm thấy khối: ${id}`);
  return el;
}

export function dataIds(root: Document | Element): string[] {
  return withAttribute(root, 'data-id').map((el) => el.getAttribute('data-id') ?? '');
}

/** Text nodes under `root` in document order, skipping whitespace-only nodes and script/style contents. */
export function editableTextNodes(root: Element): Text[] {
  const out: Text[] = [];
  const walk = (node: Node): void => {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === TEXT) {
        if ((child.nodeValue ?? '').trim() !== '') out.push(child as Text);
      } else if (child.nodeType === ELEMENT) {
        const tag = (child as Element).tagName.toLowerCase();
        if (tag !== 'script' && tag !== 'style') walk(child);
      }
    }
  };
  walk(root);
  return out;
}

/** BR-12 cleanup: removes data-action elements whose data-target no longer exists, until stable. */
export function removeDanglingActions(doc: Document): void {
  for (;;) {
    const ids = new Set(dataIds(doc));
    const dangling = withAttribute(doc, 'data-action').filter((el) => {
      const target = el.getAttribute('data-target');
      return target !== null && !ids.has(target);
    });
    if (dangling.length === 0) return;
    for (const el of dangling) el.remove();
  }
}

const COLOUR = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b|\b(?:rgba?|hsla?)\(/gi;
const NON_STYLE_ATTRS = new Set([
  'href', 'src', 'srcset', 'action', 'alt', 'title', 'placeholder', 'value', 'content', 'data-message', 'aria-label',
]);

export function rawColoursInCss(css: string): string[] {
  return css.match(COLOUR) ?? [];
}

/** Raw colour literals in style attributes, presentational attributes and <style> elements under `root`. */
export function rawColoursInHtml(root: Document | Element): string[] {
  const found: string[] = [];
  const elements = root.nodeType === ELEMENT ? [root as Element, ...Array.from(root.querySelectorAll('*'))] : Array.from(root.querySelectorAll('*'));
  for (const el of elements) {
    if (el.tagName.toLowerCase() === 'style') found.push(...rawColoursInCss(el.textContent ?? ''));
    for (const attr of Array.from(el.attributes)) {
      if (!NON_STYLE_ATTRS.has(attr.name)) found.push(...rawColoursInCss(attr.value));
    }
  }
  return found;
}
