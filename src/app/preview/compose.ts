// Composes a site folder served by the API (A-08 frames, A-18 project sites) into one self-contained
// srcdoc: local CSS/JS inlined, local assets turned into data: URLs. Parsing uses DOMParser, not regex.
import { api } from '../api/client';

const LOCAL_ORIGIN = 'https://site.invalid';

/** Folder-relative path of a reference, or null when it is external (http, data:, #hash, mailto…). */
function localPath(ref: string, fromPath: string): string | null {
  const r = ref.trim();
  if (!r || r.startsWith('#') || /^[a-z][a-z0-9+.-]*:/i.test(r) || r.startsWith('//')) return null;
  const u = new URL(r, `${LOCAL_ORIGIN}/${fromPath}`);
  if (u.origin !== LOCAL_ORIGIN) return null;
  return decodeURIComponent(u.pathname.slice(1));
}

function blobToDataUrl(b: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(b);
  });
}

class Loader {
  private cache = new Map<string, Promise<Blob | null>>();
  constructor(private base: string) {}

  blob(path: string): Promise<Blob | null> {
    let hit = this.cache.get(path);
    if (!hit) {
      hit = api.blob(this.base + path.split('/').map(encodeURIComponent).join('/')).catch(() => null);
      this.cache.set(path, hit);
    }
    return hit;
  }
  async text(path: string): Promise<string | null> {
    const b = await this.blob(path);
    return b ? b.text() : null;
  }
  async dataUrl(path: string): Promise<string | null> {
    const b = await this.blob(path);
    return b ? blobToDataUrl(b) : null;
  }
}

/** Rewrites url(...) references inside CSS text. CSS is not HTML, so a tokenising regex is the right tool here. */
async function inlineCssUrls(css: string, cssPath: string, load: Loader): Promise<string> {
  const re = /url\(\s*(['"]?)([^'")]+)\1\s*\)/g;
  const refs = [...css.matchAll(re)];
  const urls = await Promise.all(refs.map((m) => {
    const path = localPath(m[2], cssPath);
    return path ? load.dataUrl(path) : Promise.resolve(null);
  }));
  let i = 0;
  return css.replace(re, (whole) => {
    const u = urls[i++];
    return u ? `url("${u}")` : whole;
  });
}

async function inlineAttr(el: Element, attr: string, load: Loader): Promise<void> {
  const v = el.getAttribute(attr);
  const path = v ? localPath(v, 'index.html') : null;
  if (!path) return;
  const u = await load.dataUrl(path);
  if (u) el.setAttribute(attr, u);
}

async function inlineSrcset(el: Element, load: Loader): Promise<void> {
  const v = el.getAttribute('srcset');
  if (!v) return;
  const parts = await Promise.all(v.split(',').map(async (part) => {
    const [url, ...rest] = part.trim().split(/\s+/);
    const path = localPath(url, 'index.html');
    const u = path ? await load.dataUrl(path) : null;
    return [u ?? url, ...rest].join(' ');
  }));
  el.setAttribute('srcset', parts.join(', '));
}

/**
 * @param base API path of the folder, ending in "/" (e.g. "/projects/<id>/site/").
 * @param bridgeScript app-only script appended after the site's own scripts; never part of site files.
 */
export async function composeSite(base: string, bridgeScript: string | null): Promise<string> {
  const load = new Loader(base);
  const html = await load.text('index.html');
  if (html === null) throw new Error('index.html missing');
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const jobs: Promise<void>[] = [];

  for (const link of doc.querySelectorAll('link[href]')) {
    const rel = (link.getAttribute('rel') ?? '').toLowerCase().split(/\s+/);
    const path = localPath(link.getAttribute('href')!, 'index.html');
    if (!path) continue;
    if (rel.includes('stylesheet')) {
      jobs.push((async () => {
        const css = await load.text(path);
        if (css === null) return;
        const style = doc.createElement('style');
        style.textContent = await inlineCssUrls(css, path, load);
        link.replaceWith(style);
      })());
    } else if (rel.includes('icon')) {
      jobs.push(inlineAttr(link, 'href', load));
    }
  }

  for (const script of doc.querySelectorAll('script[src]')) {
    const path = localPath(script.getAttribute('src')!, 'index.html');
    if (!path) continue;
    jobs.push((async () => {
      const js = await load.text(path);
      if (js === null) return;
      const inline = doc.createElement('script');
      for (const a of script.getAttributeNames()) if (a !== 'src' && a !== 'defer' && a !== 'async') inline.setAttribute(a, script.getAttribute(a)!);
      inline.textContent = js;
      // An inline script ignores `defer`: move deferred head scripts to the end of body to keep their timing.
      if (script.hasAttribute('defer') && script.closest('head')) { script.remove(); doc.body.appendChild(inline); }
      else script.replaceWith(inline);
    })());
  }

  for (const el of doc.querySelectorAll('[src]')) if (el.tagName !== 'SCRIPT') jobs.push(inlineAttr(el, 'src', load));
  for (const el of doc.querySelectorAll('[poster]')) jobs.push(inlineAttr(el, 'poster', load));
  for (const el of doc.querySelectorAll('[srcset]')) jobs.push(inlineSrcset(el, load));
  for (const el of doc.querySelectorAll('[style*="url("]')) {
    jobs.push(inlineCssUrls(el.getAttribute('style')!, 'index.html', load).then((s) => { el.setAttribute('style', s); }));
  }
  for (const style of doc.querySelectorAll('style')) {
    jobs.push(inlineCssUrls(style.textContent ?? '', 'index.html', load).then((s) => { style.textContent = s; }));
  }

  await Promise.all(jobs);

  if (bridgeScript) {
    const s = doc.createElement('script');
    s.setAttribute('data-wn-ui', '');
    s.textContent = bridgeScript;
    doc.body.appendChild(s);
  }
  return '<!DOCTYPE html>\n' + doc.documentElement.outerHTML;
}

/** API folder of a thumb_url like "/frames/<id>/preview/index.html". */
export const folderOf = (thumbUrl: string) => thumbUrl.slice(0, thumbUrl.lastIndexOf('/') + 1);
