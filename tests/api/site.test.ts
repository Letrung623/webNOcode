import { parseHTML } from 'linkedom';
import { describe, expect, it } from 'vitest';
import { checkSite } from '../../src/api/domain';
import { makeTestDeps, type TestDeps } from '../helpers/deps';
import { bytesOf, call, drawnProject, messages, unzipText } from '../helpers/api';
import { sampleSite } from '../domain/sample-site';

const page = async (t: TestDeps, pid: string, path = 'index.html') => (await t.app.request(`/api/projects/${pid}/site/${path}`)).text();
const doc = async (t: TestDeps, pid: string) => parseHTML(await page(t, pid)).document;
const byId = (d: Document, id: string) => d.querySelector(`[data-id="${id}"]`);
const edit = (t: TestDeps, pid: string, op: unknown) => call(t, 'POST', `/projects/${pid}/site/edits`, op);
const siteFiles = async (t: TestDeps, pid: string) => {
  const zip = await bytesOf(await t.app.request(`/api/projects/${pid}/site/export.zip`));
  return new Map(Object.entries(unzipText(zip)).map(([k, v]) => [k, new TextEncoder().encode(v)]));
};

describe('site serving (A-18)', () => {
  it('A-18: serves current version files with content types', async () => {
    const t = await makeTestDeps();
    const files = sampleSite();
    files.set('assets/anh.webp', new Uint8Array([1, 2, 3]));
    const p = await drawnProject(t, files);
    const types = Object.fromEntries(await Promise.all(
      ['', 'index.html', 'base.css', 'hanh-vi.js', 'features.json', 'features/menu.md', 'assets/anh.webp'].map(async (f) =>
        [f, (await t.app.request(`/api/projects/${p.id}/site/${f}`)).headers.get('content-type')]),
    ));
    expect(types).toEqual({
      '': 'text/html; charset=utf-8', 'index.html': 'text/html; charset=utf-8', 'base.css': 'text/css; charset=utf-8',
      'hanh-vi.js': 'text/javascript; charset=utf-8', 'features.json': 'application/json; charset=utf-8',
      'features/menu.md': 'text/markdown; charset=utf-8', 'assets/anh.webp': 'image/webp',
    });
    expect((await t.app.request(`/api/projects/${p.id}/site/nope.css`)).status).toBe(404);
  });
});

describe('edits (A-19)', () => {
  it('AC-25: edit_text saves a manual_edit version with the new text', async () => {
    const t = await makeTestDeps();
    const p = await drawnProject(t);
    const r = await edit(t, p.id, { op: 'edit_text', target_ids: ['xem-mon-bac-xiu'], payload: { texts: [{ index: 2, text: '30.000đ' }] } });
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ version_seq: 2, can_undo: true });
    expect(byId(await doc(t, p.id), 'xem-mon-bac-xiu')!.textContent).toContain('30.000đ');
    const cause = await t.pg.query<{ cause: string }>('select cause from site_versions where project_id = $1 and seq = 2', [p.id]);
    expect(cause.rows[0].cause).toBe('manual_edit');
  });

  it('A-19: a target id that is not in this site → 400', async () => {
    const t = await makeTestDeps();
    const p = await drawnProject(t);
    const r = await edit(t, p.id, { op: 'delete', target_ids: ['khong-co'] });
    expect(r.status).toBe(400);
    expect(r.json.error.code).toBe('VALIDATION');
    expect((await edit(t, p.id, { op: 'lam-bay', target_ids: [] })).status).toBe(400);
  });

  it('AC-26: duplicate → xem-mon-bac-xiu-2 with the same data-feature, no duplicate ids', async () => {
    const t = await makeTestDeps();
    const p = await drawnProject(t);
    await edit(t, p.id, { op: 'duplicate', target_ids: ['xem-mon-bac-xiu'] });
    const d = await doc(t, p.id);
    expect(byId(d, 'xem-mon-bac-xiu-2')!.getAttribute('data-feature')).toBe(byId(d, 'xem-mon-bac-xiu')!.getAttribute('data-feature'));
    expect(byId(d, 'xem-them-bac-xiu-2')).not.toBeNull();
    expect(checkSite(await siteFiles(t, p.id), t.deps.assets.siteHanhViJs).filter((e) => e.startsWith('Trùng'))).toEqual([]);
  });

  it('AC-27: "Màu khác" adds --mau-them-1 to :root, no raw colour in index.html', async () => {
    const t = await makeTestDeps();
    const p = await drawnProject(t);
    const r = await edit(t, p.id, { op: 'set_color', target_ids: ['xem-chan-trang'], payload: { property: 'background-color', custom: '#ff6600' } });
    expect(r.status).toBe(200);
    const css = await page(t, p.id, 'base.css');
    expect(css.slice(0, css.indexOf('}'))).toContain('--mau-them-1');
    expect(css).toContain('[data-id="xem-chan-trang"] { background-color: var(--mau-them-1); }');
    expect(await page(t, p.id)).not.toMatch(/#ff6600/i);
  });

  it('AC-29: move changes only DOM order, no absolute positioning', async () => {
    const t = await makeTestDeps();
    const p = await drawnProject(t);
    const r = await edit(t, p.id, { op: 'move', target_ids: ['xem-chan-trang'], payload: { parent_id: 'trang-chu', before_id: 'xem-phan-menu' } });
    expect(r.status).toBe(200);
    const html = await page(t, p.id);
    expect(html.indexOf('data-id="xem-chan-trang"')).toBeLessThan(html.indexOf('data-id="xem-phan-menu"'));
    expect(html).not.toMatch(/position:\s*absolute|top:\s*\d+px/);
    expect(byId(await doc(t, p.id), 'xem-chan-trang')!.getAttribute('data-feature')).toBe('lien-he');
    expect(await page(t, p.id, 'base.css')).toBe(t.deps.assets.siteBaseCss);
  });

  it('AC-33: Thẻ món dropped into xem-luoi-mon gets fresh ids and data-feature=menu; top level gets chung', async () => {
    const t = await makeTestDeps();
    const p = await drawnProject(t);
    const r = await edit(t, p.id, { op: 'insert_part', target_ids: [], payload: { part: { source: 'builtin', id: 'the-mon' }, parent_id: 'xem-luoi-mon', before_id: null } });
    expect(r.status).toBe(200);
    let d = await doc(t, p.id);
    expect(byId(d, 'phan-the-mon-2')!.getAttribute('data-feature')).toBe('menu');
    await edit(t, p.id, { op: 'insert_part', target_ids: [], payload: { part: { source: 'builtin', id: 'the-mon' }, parent_id: 'trang-chu', before_id: null } });
    d = await doc(t, p.id);
    expect(byId(d, 'phan-the-mon-3')!.getAttribute('data-feature')).toBe('chung');
    const cause = await t.pg.query<{ cause: string }>('select cause from site_versions where project_id = $1 order by seq desc limit 1', [p.id]);
    expect(cause.rows[0].cause).toBe('part_insert');
  });
});

describe('undo (A-21)', () => {
  it('AC-30: 3 edits + 3 undos restore the original; a 4th → 409 NOTHING_TO_UNDO', async () => {
    const t = await makeTestDeps();
    const p = await drawnProject(t);
    const original = await page(t, p.id);
    for (const id of ['xem-chan-trang', 'xem-phan-dat-mon', 'xem-mon-bac-xiu']) await edit(t, p.id, { op: 'delete', target_ids: [id] });
    for (let i = 0; i < 3; i++) expect((await call(t, 'POST', `/projects/${p.id}/site/undo`)).status).toBe(200);
    expect(await page(t, p.id)).toBe(original);
    expect((await call(t, 'GET', `/projects/${p.id}`)).json.can_undo).toBe(false);
    const fourth = await call(t, 'POST', `/projects/${p.id}/site/undo`);
    expect(fourth.status).toBe(409);
    expect(fourth.json.error.code).toBe('NOTHING_TO_UNDO');
  });

  it('AC-30: with 60 edits exactly 50 can be undone', async () => {
    const t = await makeTestDeps();
    const p = await drawnProject(t);
    for (let i = 1; i <= 60; i++) {
      const r = await edit(t, p.id, { op: 'edit_text', target_ids: ['xem-mon-bac-xiu'], payload: { texts: [{ index: 2, text: `${i}.000đ` }] } });
      expect(r.status).toBe(200);
    }
    let undone = 0;
    while ((await call(t, 'POST', `/projects/${p.id}/site/undo`)).status === 200) undone++;
    expect(undone).toBe(50);
    expect(byId(await doc(t, p.id), 'xem-mon-bac-xiu')!.textContent).toContain('10.000đ');
    const kept = await t.pg.query<{ n: number }>('select count(*)::int as n from site_versions where project_id = $1', [p.id]);
    expect(kept.rows[0].n).toBeLessThanOrEqual(51);
  });

  it('UC-15: undo restores a deleted feature', async () => {
    const t = await makeTestDeps();
    const p = await drawnProject(t);
    await call(t, 'DELETE', `/projects/${p.id}/features/dat-mon`);
    await call(t, 'POST', `/projects/${p.id}/site/undo`);
    expect(byId(await doc(t, p.id), 'xem-phan-dat-mon')).not.toBeNull();
    expect((await call(t, 'GET', `/projects/${p.id}`)).json.features).toHaveLength(3);
  });
});

describe('feature delete (A-22)', () => {
  it('AC-31: deleting Đặt món removes its blocks, renumbers, deletes the md, passes check_site, posts a chip', async () => {
    const t = await makeTestDeps();
    const p = await drawnProject(t);
    const r = await call(t, 'DELETE', `/projects/${p.id}/features/dat-mon`);
    expect(r.status).toBe(200);
    expect(r.json.features).toEqual([
      { id: 'menu', ten: 'Xem menu', thu_tu: 1, trang_thai: 'xong' },
      { id: 'lien-he', ten: 'Liên hệ', thu_tu: 2, trang_thai: 'xong' },
    ]);
    const d = await doc(t, p.id);
    expect(byId(d, 'xem-phan-dat-mon')).toBeNull();
    expect(byId(d, 'xem-phan-menu')!.getAttribute('data-feature')).toBe('menu');
    const files = await siteFiles(t, p.id);
    expect(files.has('features/dat-mon.md')).toBe(false);
    expect(checkSite(files, t.deps.assets.siteHanhViJs)).toEqual([]);
    const chips = (await messages(t, p.id, 'create_ui')).filter((m) => m.role === 'system_event');
    expect(chips.map((m) => m.content.text)).toEqual(['🗑 Đã xoá chức năng Đặt món']);
  });

  it('AC-32: not calling A-22 (cancel) changes nothing; unknown feature → 404', async () => {
    const t = await makeTestDeps();
    const p = await drawnProject(t);
    expect((await call(t, 'DELETE', `/projects/${p.id}/features/khong-co`)).status).toBe(404);
    expect((await call(t, 'GET', `/projects/${p.id}`)).json).toMatchObject({ site_version_seq: 1, features: expect.arrayContaining([expect.objectContaining({ id: 'dat-mon' })]) });
  });
});

describe('export (A-23)', () => {
  it('AC-35: giao-dien-<slug>.zip holds the current version and no edit-layer code', async () => {
    const t = await makeTestDeps();
    const files = sampleSite();
    files.set('assets/logo.png', new Uint8Array([137, 80, 78, 71]));
    const p = await drawnProject(t, files, 'Cà phê Gió Biển');
    await edit(t, p.id, { op: 'delete', target_ids: ['xem-chan-trang'] });
    const res = await t.app.request(`/api/projects/${p.id}/site/export.zip`);
    expect(res.headers.get('content-type')).toBe('application/zip');
    expect(res.headers.get('content-disposition')).toContain('giao-dien-ca-phe-gio-bien.zip');
    const zip = unzipText(await bytesOf(res));
    expect(Object.keys(zip).sort()).toEqual([
      'assets/logo.png', 'base.css', 'features.json', 'features/dat-mon.md', 'features/lien-he.md', 'features/menu.md', 'hanh-vi.js', 'index.html',
    ]);
    expect(zip['index.html']).not.toContain('xem-chan-trang');
    expect(zip['hanh-vi.js']).toBe(t.deps.assets.siteHanhViJs);
    expect(Object.values(zip).join('\n')).not.toMatch(/postMessage|edit-layer|lop-sua/);
  });

  it('AC-36: attach-site lists the current site zip as the UI file of the same project', async () => {
    const t = await makeTestDeps();
    const p = await drawnProject(t, sampleSite(), 'Gió Biển');
    const r = await call(t, 'POST', `/projects/${p.id}/files/attach-site`);
    expect(r.status).toBe(201);
    expect(r.json).toMatchObject({ kind: 'ui_zip', file_name: 'giao-dien-gio-bien.zip', sent_to_ai: false });
    const listed = (await call(t, 'GET', `/projects/${p.id}/files`)).json;
    expect(listed.map((f: any) => [f.kind, f.file_name])).toEqual([['ui_zip', 'giao-dien-gio-bien.zip']]);
    expect((await call(t, 'GET', `/projects/${p.id}`)).json.status).toBe('spec_interview');
    // A second attach replaces the previous UI file.
    await call(t, 'POST', `/projects/${p.id}/files/attach-site`);
    expect((await call(t, 'GET', `/projects/${p.id}/files`)).json).toHaveLength(1);
  });
});
