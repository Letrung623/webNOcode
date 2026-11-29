// The edit bridge: a script appended to the preview srcdoc only (never to site files).
// `bridgeMain` is serialised with Function.prototype.toString, so it must stay self-contained:
// no imports, no references to module scope, plain DOM APIs only.
import type { BridgeInit, BridgeStrings, FromBridge, ToBridge } from './protocol';

export function bridgeScript(init: BridgeInit, strings: BridgeStrings): string {
  const json = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c');
  return `(${bridgeMain.toString()})(${json(init)}, ${json(strings)});`;
}

function bridgeMain(init: BridgeInit, S: BridgeStrings): void {
  const post = (m: FromBridge) => window.parent.postMessage(m, '*');
  let mode = init.mode;
  let highlight = init.highlight;
  let selected: Element[] = [];
  let hovered: Element | null = null;
  let editing: { block: Element; spans: HTMLElement[]; originals: string[] } | null = null;
  let press: { x: number; y: number; block: Element | null; shift: boolean } | null = null;
  let drag: { kind: 'move'; el: Element } | { kind: 'rect' } | null = null;
  let suppressClick = false;
  let toolbar: HTMLElement | null = null;
  let picker: HTMLElement | null = null;
  const line = ui('div', 'wn-line');
  const box = ui('div', 'wn-rect');

  const style = document.createElement('style');
  style.setAttribute('data-wn-ui', '');
  style.textContent = [
    'body.wn-edit [data-wn-hover]{outline:2px dashed #2e7d3a!important;outline-offset:-2px;cursor:grab}',
    'body.wn-edit [data-wn-sel]{outline:2.5px solid #2e7d3a!important;outline-offset:-2px}',
    'body.wn-edit [data-wn-multi]{box-shadow:0 0 0 3px #a8e0a0,inset 0 0 0 9999px rgba(168,224,160,.35)!important}',
    '[data-wn-hl]{outline:3px solid #2e7d3a!important;outline-offset:-3px}',
    '[data-wn-dim]{opacity:.22!important;filter:grayscale(.6)}',
    '[data-wn-text]{outline:1px dashed #f4b942;outline-offset:1px;cursor:text}',
    'body.wn-dragging,body.wn-dragging *{cursor:grabbing!important;user-select:none}',
    '.wn-toolbar,.wn-picker{position:fixed;z-index:2147483646;font:600 13px "Be Vietnam Pro","Segoe UI",system-ui,sans-serif;box-shadow:0 12px 36px rgba(31,92,41,.22)}',
    '.wn-toolbar{display:flex;gap:2px;background:#1f5c29;border-radius:10px;padding:4px}',
    '.wn-toolbar button{background:transparent;border:none;color:#fff;padding:5px 9px;border-radius:7px;cursor:pointer;font:inherit}',
    '.wn-toolbar button:hover{background:#2e7d3a}',
    '.wn-picker{background:#fff;color:#1d2a1f;border:1px solid #dde7d8;border-radius:12px;padding:10px;width:250px}',
    '.wn-tabs{display:flex;gap:4px;margin-bottom:8px}',
    '.wn-tabs button{flex:1;border:1.5px solid #dde7d8;background:#fff;color:inherit;border-radius:999px;padding:4px;cursor:pointer;font:inherit}',
    '.wn-tabs button[aria-pressed=true]{background:#2e7d3a;border-color:#2e7d3a;color:#fff}',
    '.wn-swatches{display:grid;grid-template-columns:repeat(6,1fr);gap:6px}',
    '.wn-swatches button{height:28px;border-radius:7px;border:1px solid #dde7d8;cursor:pointer}',
    '.wn-other{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:10px}',
    '.wn-other input{width:44px;height:28px;border:none;padding:0;background:none;cursor:pointer}',
    '.wn-line{position:fixed;z-index:2147483645;background:#2e7d3a;pointer-events:none;border-radius:2px;display:none}',
    '.wn-rect{position:fixed;z-index:2147483645;border:1.5px dashed #2e7d3a;background:rgba(168,224,160,.2);pointer-events:none;display:none}',
  ].join('\n');
  document.head.appendChild(style);
  document.body.appendChild(line);
  document.body.appendChild(box);

  function ui(tag: string, cls: string): HTMLElement {
    const el = document.createElement(tag);
    el.className = cls;
    el.setAttribute('data-wn-ui', '');
    return el;
  }
  const inUi = (n: Node | null) => !!(n && (n instanceof Element ? n : n.parentElement)?.closest('[data-wn-ui]'));
  const isPage = (el: Element) => el.hasAttribute('data-page');
  const idOf = (el: Element) => el.getAttribute('data-id')!;
  function blockAt(n: EventTarget | null): Element | null {
    const el = n instanceof Element ? n : n instanceof Node ? n.parentElement : null;
    if (!el || inUi(el)) return null;
    return el.closest('[data-id]');
  }
  const parentBlock = (el: Element) => el.parentElement?.closest('[data-id]') ?? null;
  const allBlocks = () => [...document.querySelectorAll('[data-id]')].filter((el) => !inUi(el));
  const isTextField = (n: EventTarget | null) =>
    n instanceof HTMLElement && (n.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(n.tagName));

  // ---- highlight (UC-09): outline the feature's outermost blocks, dim every other [data-feature] block ----
  function applyHighlight() {
    for (const el of document.querySelectorAll('[data-wn-hl],[data-wn-dim]')) el.removeAttribute('data-wn-hl'), el.removeAttribute('data-wn-dim');
    if (!highlight) return;
    const id = highlight;
    const all = [...document.querySelectorAll('[data-feature]')].filter((el) => !inUi(el));
    const has = (el: Element) => (el.getAttribute('data-feature') ?? '').split(/\s+/).includes(id);
    const hit = all.filter(has);
    for (const el of hit) if (!hit.some((m) => m !== el && m.contains(el))) el.setAttribute('data-wn-hl', '');
    for (const el of all) {
      if (has(el) || hit.some((m) => el.contains(m) || m.contains(el))) continue;
      if (el.parentElement?.closest('[data-wn-dim]')) continue;
      el.setAttribute('data-wn-dim', '');
    }
  }

  // ---- selection ----
  function selectionRect() {
    if (!selected.length) return null;
    const rs = selected.map((el) => el.getBoundingClientRect());
    return {
      top: Math.min(...rs.map((r) => r.top)), left: Math.min(...rs.map((r) => r.left)),
      bottom: Math.max(...rs.map((r) => r.bottom)), right: Math.max(...rs.map((r) => r.right)),
    };
  }
  function reportSelection() {
    const first = selected[0];
    let label = '';
    if (first) {
      const h = first.matches('h1,h2,h3,h4,h5,h6') ? first : first.querySelector('h1,h2,h3,h4,h5,h6');
      label = (h?.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40) || idOf(first);
    }
    post({ wn: 'selection', selection: { ids: selected.map(idOf), label, rect: selectionRect() } });
  }
  function setSelection(els: Element[]) {
    closePicker();
    for (const el of document.querySelectorAll('[data-wn-sel],[data-wn-multi]')) el.removeAttribute('data-wn-sel'), el.removeAttribute('data-wn-multi');
    selected = els.filter((el, i) => els.indexOf(el) === i);
    for (const el of selected) el.setAttribute(selected.length > 1 ? 'data-wn-multi' : 'data-wn-sel', '');
    renderToolbar();
    reportSelection();
  }

  // ---- toolbar #thanh-sua-nho on the single selected block ----
  function button(parent: HTMLElement, id: string, text: string, onClick: () => void): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = text;
    if (id) b.setAttribute('data-id', id);
    b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); onClick(); });
    parent.appendChild(b);
    return b;
  }
  function renderToolbar() {
    toolbar?.remove();
    toolbar = null;
    if (mode !== 'edit' || selected.length !== 1 || editing) return;
    const el = selected[0];
    const id = idOf(el);
    toolbar = ui('div', 'wn-toolbar');
    toolbar.setAttribute('data-id', 'thanh-sua-nho');
    button(toolbar, 'nut-sua-chu', S.suaChu, () => startTextEdit(el));
    button(toolbar, 'nut-doi-mau', S.doiMau, () => (picker ? closePicker() : openPicker(el)));
    button(toolbar, 'nut-nhan-doi', S.nhanDoi, () => post({ wn: 'edit', op: { op: 'duplicate', target_ids: [id] } }));
    button(toolbar, 'nut-xoa-phan', S.xoa, () => post({ wn: 'edit', op: { op: 'delete', target_ids: [id] } }));
    document.body.appendChild(toolbar);
    placeToolbar();
  }
  function placeToolbar() {
    if (!toolbar || !selected[0]) return;
    const r = selected[0].getBoundingClientRect();
    const w = toolbar.offsetWidth;
    toolbar.style.top = Math.max(4, Math.min(innerHeight - 40, r.top + 8)) + 'px';
    toolbar.style.left = Math.max(4, Math.min(innerWidth - w - 4, r.right - w - 8)) + 'px';
    if (picker) {
      picker.style.top = Math.min(innerHeight - picker.offsetHeight - 4, toolbar.offsetTop + 42) + 'px';
      picker.style.left = Math.max(4, Math.min(innerWidth - 254, toolbar.offsetLeft + w - 250)) + 'px';
    }
  }

  // ---- Đổi màu (BR-18): palette from :root variables, plus "Màu khác" ----
  function paletteVars(): string[] {
    const names: string[] = [];
    const probe = document.documentElement;
    for (const sheet of document.styleSheets) {
      let rules: CSSRuleList;
      try { rules = sheet.cssRules; } catch { continue; }
      for (const rule of rules) {
        if (!(rule instanceof CSSStyleRule) || !/(^|,)\s*:root\s*(,|$)/.test(rule.selectorText)) continue;
        for (let i = 0; i < rule.style.length; i++) {
          const name = rule.style[i];
          if (!name.startsWith('--') || names.includes(name)) continue;
          const v = getComputedStyle(probe).getPropertyValue(name).trim();
          if (v && CSS.supports('color', v)) names.push(name);
        }
      }
    }
    return names;
  }
  function openPicker(el: Element) {
    closePicker();
    const id = idOf(el);
    let property: 'color' | 'background-color' = 'color';
    picker = ui('div', 'wn-picker');
    picker.setAttribute('data-id', 'o-doi-mau');
    const tabs = document.createElement('div');
    tabs.className = 'wn-tabs';
    const tChu = button(tabs, 'nut-mau-chu', S.mauChu, () => setProp('color'));
    const tNen = button(tabs, 'nut-mau-nen', S.mauNen, () => setProp('background-color'));
    function setProp(p: typeof property) {
      property = p;
      tChu.setAttribute('aria-pressed', String(p === 'color'));
      tNen.setAttribute('aria-pressed', String(p === 'background-color'));
    }
    setProp('color');
    const grid = document.createElement('div');
    grid.className = 'wn-swatches';
    for (const name of paletteVars()) {
      const b = button(grid, '', '', () => { closePicker(); post({ wn: 'edit', op: { op: 'set_color', target_ids: [id], payload: { property, variable: name } } }); });
      b.title = name;
      b.style.background = `var(${name})`;
    }
    const other = document.createElement('label');
    other.className = 'wn-other';
    other.textContent = S.mauKhac;
    const input = document.createElement('input');
    input.type = 'color';
    input.setAttribute('data-id', 'o-mau-khac');
    input.addEventListener('change', () => {
      closePicker();
      post({ wn: 'edit', op: { op: 'set_color', target_ids: [id], payload: { property, custom: input.value } } });
    });
    other.appendChild(input);
    picker.appendChild(tabs);
    picker.appendChild(grid);
    picker.appendChild(other);
    document.body.appendChild(picker);
    placeToolbar();
  }
  function closePicker() { picker?.remove(); picker = null; }

  // ---- Sửa chữ: each non-blank text node becomes an editable span; `index` follows document order ----
  function textNodes(block: Element): Text[] {
    const out: Text[] = [];
    (function visit(n: Node) {
      for (let c = n.firstChild; c; c = c.nextSibling) {
        if (c.nodeType === Node.TEXT_NODE) { if (/\S/.test(c.nodeValue ?? '')) out.push(c as Text); }
        else if (c instanceof Element && !/^(SCRIPT|STYLE)$/.test(c.tagName.toUpperCase()) && !c.hasAttribute('data-wn-ui')) visit(c);
      }
    })(block);
    return out;
  }
  function startTextEdit(block: Element) {
    stopTextEdit(true);
    const nodes = textNodes(block);
    if (!nodes.length) return;
    const spans: HTMLElement[] = [];
    for (const [i, n] of nodes.entries()) {
      const span = document.createElement('span');
      span.setAttribute('data-wn-text', String(i));
      try { span.contentEditable = 'plaintext-only'; } catch { span.contentEditable = 'true'; }
      n.parentNode!.insertBefore(span, n);
      span.appendChild(n);
      span.addEventListener('focusout', () => setTimeout(() => {
        if (editing && !editing.spans.includes(document.activeElement as HTMLElement)) stopTextEdit(true);
      }, 0));
      spans.push(span);
    }
    editing = { block, spans, originals: nodes.map((n) => n.nodeValue ?? '') };
    renderToolbar();
    const first = spans[0];
    first.focus();
    const range = document.createRange();
    range.selectNodeContents(first);
    getSelection()?.removeAllRanges();
    getSelection()?.addRange(range);
    post({ wn: 'toast', text: S.bamVaoChu });
  }
  function stopTextEdit(commit: boolean) {
    if (!editing) return;
    const { block, spans, originals } = editing;
    editing = null;
    const texts: { index: number; text: string }[] = [];
    spans.forEach((span, i) => {
      const text = span.textContent ?? '';
      if (commit && text !== originals[i]) texts.push({ index: i, text });
      span.replaceWith(document.createTextNode(commit ? text : originals[i]));
    });
    block.normalize();
    renderToolbar();
    if (texts.length) post({ wn: 'edit', op: { op: 'edit_text', target_ids: [idOf(block)], payload: { texts } } });
  }

  // ---- drop placement (BR-20): parent block + the sibling block to insert before ----
  const LEAF = /^(INPUT|TEXTAREA|SELECT|BUTTON|IMG|P|H[1-6]|SPAN|A|LABEL|B|STRONG|EM|I|BR|HR|SVG|VIDEO|IFRAME|SMALL)$/;
  function childBlocks(el: Element): Element[] {
    return [...el.querySelectorAll('[data-id]')].filter((c) => !inUi(c) && parentBlock(c) === el);
  }
  function nextBlock(el: Element, skip: Element | null): Element | null {
    for (let n = el.nextElementSibling; n; n = n.nextElementSibling) if (n.hasAttribute('data-id') && n !== skip && !inUi(n)) return n;
    return null;
  }
  function isRow(container: Element | null, el: Element): boolean {
    if (!container) return false;
    const cs = getComputedStyle(el.parentElement ?? container);
    if (cs.display.includes('grid')) return cs.gridTemplateColumns.trim().split(/\s+/).length > 1;
    if (cs.display.includes('flex')) return !cs.flexDirection.startsWith('column') && (cs.flexWrap === 'nowrap' || el.getBoundingClientRect().width < (el.parentElement ?? container).getBoundingClientRect().width * 0.7);
    return getComputedStyle(el).display.startsWith('inline');
  }
  type Drop = { parent_id: string; before_id: string | null; line: { x: number; y: number; w: number; h: number } };
  function dropTarget(x: number, y: number, dragged: Element | null): Drop | null {
    line.style.display = 'none';
    let el = blockAt(document.elementFromPoint(x, y));
    if (!el || (dragged && (dragged === el || dragged.contains(el)))) return null;
    const r = el.getBoundingClientRect();
    const empty = !LEAF.test(el.tagName.toUpperCase()) && childBlocks(el).filter((c) => c !== dragged).length === 0;
    const inner = empty && y > r.top + r.height * 0.25 && y < r.bottom - r.height * 0.25;
    if (isPage(el) || inner || !parentBlock(el)) {
      // drop inside el, between its child blocks
      const kids = childBlocks(el).filter((c) => c !== dragged);
      const before = kids.find((c) => { const cr = c.getBoundingClientRect(); return y < cr.top + cr.height / 2; }) ?? null;
      const ref = before ?? kids[kids.length - 1];
      const rr = ref ? ref.getBoundingClientRect() : r;
      const ly = ref ? (before ? rr.top : rr.bottom) : r.top + r.height / 2;
      return { parent_id: idOf(el), before_id: before ? idOf(before) : null, line: { x: rr.left, y: ly - 2, w: rr.width, h: 4 } };
    }
    const parent = parentBlock(el)!;
    const row = isRow(parent, el);
    const after = row ? x > r.left + r.width / 2 : y > r.top + r.height / 2;
    let before: Element | null = el;
    if (after) before = nextBlock(el, dragged);
    if (before === dragged) before = nextBlock(dragged!, dragged);
    const l = row
      ? { x: (after ? r.right : r.left) - 2, y: r.top, w: 4, h: r.height }
      : { x: r.left, y: (after ? r.bottom : r.top) - 2, w: r.width, h: 4 };
    return { parent_id: idOf(parent), before_id: before ? idOf(before) : null, line: l };
  }
  function showLine(d: Drop | null) {
    if (!d) { line.style.display = 'none'; return; }
    Object.assign(line.style, { display: 'block', left: d.line.x + 'px', top: d.line.y + 'px', width: d.line.w + 'px', height: d.line.h + 'px' });
  }

  // ---- mode ----
  function setMode(m: typeof mode) {
    mode = m;
    document.body.classList.toggle('wn-edit', m === 'edit');
    if (m !== 'edit') {
      stopTextEdit(true);
      hovered?.removeAttribute('data-wn-hover');
      hovered = null;
      if (selected.length) setSelection([]);
    }
    renderToolbar();
  }

  // ---- event layer: capture phase on window runs before the site's own hanh-vi.js listeners ----
  const editingSpan = (n: EventTarget | null) => !!(editing && n instanceof Node && editing.spans.some((s) => s.contains(n)));

  window.addEventListener('click', (e) => {
    if (mode !== 'edit' || inUi(e.target as Node)) return;
    e.stopPropagation();
    if (editingSpan(e.target)) return;
    e.preventDefault();
    if (suppressClick) { suppressClick = false; return; }
    const block = blockAt(e.target);
    if (!block || isPage(block)) { if (!e.shiftKey) setSelection([]); return; }
    if (e.shiftKey) setSelection(selected.includes(block) ? selected.filter((s) => s !== block) : [...selected, block]);
    else setSelection([block]);
  }, true);

  window.addEventListener('dblclick', (e) => {
    if (mode !== 'edit' || inUi(e.target as Node) || editingSpan(e.target)) return;
    e.preventDefault();
    e.stopPropagation();
    const block = blockAt(e.target);
    if (block && !isPage(block)) { setSelection([block]); startTextEdit(block); }
  }, true);

  for (const type of ['submit', 'input', 'change', 'keypress']) {
    window.addEventListener(type, (e) => {
      if (mode === 'edit' && !inUi(e.target as Node) && !editingSpan(e.target)) { e.stopPropagation(); if (type === 'submit') e.preventDefault(); }
    }, true);
  }

  window.addEventListener('mousedown', (e) => {
    if (mode !== 'edit' || e.button !== 0 || inUi(e.target as Node)) return;
    if (editingSpan(e.target)) return;
    if (editing) stopTextEdit(true);
    closePicker();
    e.preventDefault();
    suppressClick = false;
    press = { x: e.clientX, y: e.clientY, block: blockAt(e.target), shift: e.shiftKey };
  }, true);

  window.addEventListener('mousemove', (e) => {
    if (mode !== 'edit') return;
    if (!press) {
      const b = blockAt(e.target);
      const next = b && !isPage(b) && !editingSpan(e.target) ? b : null;
      if (next !== hovered) { hovered?.removeAttribute('data-wn-hover'); hovered = next; hovered?.setAttribute('data-wn-hover', ''); }
      return;
    }
    if (!drag) {
      if (Math.hypot(e.clientX - press.x, e.clientY - press.y) < 5) return;
      drag = press.shift || !press.block || isPage(press.block) ? { kind: 'rect' } : { kind: 'move', el: press.block };
      document.body.classList.add('wn-dragging');
      hovered?.removeAttribute('data-wn-hover');
      hovered = null;
    }
    if (drag.kind === 'move') showLine(dropTarget(e.clientX, e.clientY, drag.el));
    else Object.assign(box.style, {
      display: 'block', left: Math.min(press.x, e.clientX) + 'px', top: Math.min(press.y, e.clientY) + 'px',
      width: Math.abs(e.clientX - press.x) + 'px', height: Math.abs(e.clientY - press.y) + 'px',
    });
  }, true);

  window.addEventListener('mouseup', (e) => {
    if (!press) return;
    const p = press;
    const d = drag;
    press = null;
    drag = null;
    document.body.classList.remove('wn-dragging');
    if (!d) return;
    suppressClick = true;
    setTimeout(() => { suppressClick = false; }, 0);
    if (d.kind === 'move') {
      const target = dropTarget(e.clientX, e.clientY, d.el);
      line.style.display = 'none';
      if (target) post({ wn: 'edit', op: { op: 'move', target_ids: [idOf(d.el)], payload: { parent_id: target.parent_id, before_id: target.before_id } } });
      return;
    }
    box.style.display = 'none';
    const r = { l: Math.min(p.x, e.clientX), t: Math.min(p.y, e.clientY), r: Math.max(p.x, e.clientX), b: Math.max(p.y, e.clientY) };
    const inside = allBlocks().filter((el) => {
      if (isPage(el)) return false;
      const br = el.getBoundingClientRect();
      return br.width > 0 && br.left >= r.l && br.right <= r.r && br.top >= r.t && br.bottom <= r.b;
    });
    const outer = inside.filter((el) => !inside.some((o) => o !== el && o.contains(el)));
    setSelection(p.shift ? [...selected, ...outer] : outer);
  }, true);

  // Parts dragged from the app's #kho-phan: the app knows which part; the iframe reports where.
  window.addEventListener('dragover', (e) => {
    if (mode !== 'edit') return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    showLine(dropTarget(e.clientX, e.clientY, null));
  }, true);
  window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) line.style.display = 'none'; }, true);
  window.addEventListener('drop', (e) => {
    if (mode !== 'edit') return;
    e.preventDefault();
    e.stopPropagation();
    const target = dropTarget(e.clientX, e.clientY, null);
    line.style.display = 'none';
    if (target) post({ wn: 'part-drop', parent_id: target.parent_id, before_id: target.before_id });
  }, true);

  window.addEventListener('keydown', (e) => {
    if (editing && editingSpan(e.target)) {
      if (e.key === 'Enter') { e.preventDefault(); stopTextEdit(true); }
      else if (e.key === 'Escape') { e.preventDefault(); stopTextEdit(false); }
      e.stopPropagation();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !isTextField(e.target)) {
      e.preventDefault();
      post({ wn: 'undo' });
    } else if (e.key === 'Escape' && mode === 'edit') setSelection([]);
  }, true);

  // ---- place reporting (page shown + scroll), so the app can restore it after reloading an edit ----
  const pages = () => [...document.querySelectorAll('[data-page]')];
  const shownPage = () => pages().find((p) => !(p as HTMLElement).hidden) ?? null;
  let placeTimer: ReturnType<typeof setTimeout> | undefined;
  function reportPlace() {
    clearTimeout(placeTimer);
    placeTimer = setTimeout(() => {
      const pg = shownPage();
      post({ wn: 'place', page: pg ? idOf(pg) : null, scrollY: Math.round(scrollY) });
    }, 150);
  }
  new MutationObserver(reportPlace).observe(document.body, { attributes: true, attributeFilter: ['hidden'], subtree: true });
  window.addEventListener('scroll', () => {
    reportPlace();
    placeToolbar();
    if (selected.length) reportSelection();
  }, true);
  window.addEventListener('resize', () => { placeToolbar(); if (selected.length) reportSelection(); });

  window.addEventListener('message', (e) => {
    if (e.source !== window.parent) return;
    const m = e.data as ToBridge;
    if (m?.wn === 'highlight') { highlight = m.featureId; applyHighlight(); }
    else if (m?.wn === 'mode') setMode(m.mode);
    else if (m?.wn === 'clear-selection') setSelection([]);
  });

  // ---- start ----
  if (init.page) {
    const target = pages().find((p) => idOf(p) === init.page);
    if (target) for (const p of pages()) (p as HTMLElement).hidden = p !== target;
  }
  setMode(mode);
  applyHighlight();
  const keep = init.selected.map((id) => document.querySelector(`[data-id="${CSS.escape(id)}"]`)).filter((el): el is Element => !!el && !inUi(el));
  setSelection(keep);
  if (init.scrollY) requestAnimationFrame(() => scrollTo(0, init.scrollY));
  post({ wn: 'ready' });
}
