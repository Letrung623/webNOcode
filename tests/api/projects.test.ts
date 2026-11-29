import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { projects } from '../../src/api/db/schema';
import { text } from '../../src/api/ai/fake';
import { defaultProjectName } from '../../src/api/services/projects';
import { makeTestDeps } from '../helpers/deps';
import { bytesOf, call, chat, drawnProject, form, newProject, uploadFrame, withKey } from '../helpers/api';

const png = (size: number) => { const b = new Uint8Array(size); b.set([0x89, 0x50, 0x4e, 0x47]); return b; };

describe('projects (A-09..A-14)', () => {
  it('AC-10: selecting a frame on a new project sets it; selecting again (null) clears it', async () => {
    const t = await makeTestDeps();
    const f = (await uploadFrame(t, 'ban-hang')).json;
    const p = await newProject(t);
    expect(p.status).toBe('draft');
    const sel = await call(t, 'PATCH', `/projects/${p.id}`, { frame_id: f.id });
    expect(sel.json).toMatchObject({ frame_id: f.id, frame_code: 'BH-01', status: 'draft' });
    const clear = await call(t, 'PATCH', `/projects/${p.id}`, { frame_id: null });
    expect(clear.json).toMatchObject({ frame_id: null, frame_code: null });
  });

  it('AC-11: nothing is created until the client creates a project', async () => {
    const t = await makeTestDeps();
    await call(t, 'GET', '/frames?group=ban-hang');
    await call(t, 'GET', '/projects');
    expect((await call(t, 'GET', '/projects')).json).toEqual([]);
  });

  it('UC-05: default name is "Dự án dd/mm/yyyy HH:mm" in Vietnam time', async () => {
    expect(defaultProjectName(new Date('2026-11-29T17:05:00Z'))).toBe('Dự án 30/11/2026 00:05');
    const t = await makeTestDeps({ now: new Date('2026-11-29T03:04:00Z') });
    const p = await newProject(t);
    expect(p.name).toBe('Dự án 29/11/2026 10:04');
    expect(p.last_screen).toBe('tao-giao-dien');
    expect((await newProject(t, 'trien-khai')).last_screen).toBe('trien-khai');
  });

  it('AC-12: PATCH frame_id on a drawn project → 409 FRAME_LOCKED', async () => {
    const t = await makeTestDeps();
    const f = (await uploadFrame(t, 'ban-hang')).json;
    const p = await drawnProject(t);
    const r = await call(t, 'PATCH', `/projects/${p.id}`, { frame_id: f.id });
    expect(r.status).toBe(409);
    expect(r.json.error.code).toBe('FRAME_LOCKED');
  });

  it('AC-13: a 1 MB png is saved and later copied into the site as assets/logo.png', async () => {
    const t = await makeTestDeps();
    const p = await newProject(t);
    const r = await call(t, 'POST', `/projects/${p.id}/logo`, form({}, [{ name: 'logo.png', bytes: png(1024 * 1024) }], 'file'));
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ logo_url: `/projects/${p.id}/logo` });
    const logo = await t.app.request(`/api/projects/${p.id}/logo`);
    expect(logo.headers.get('content-type')).toBe('image/png');
    expect((await bytesOf(logo)).length).toBe(1024 * 1024);
    expect((await call(t, 'GET', `/projects/${p.id}`)).json.logo_url).toBe(`/projects/${p.id}/logo`);
  });

  it('AC-13: a 6 MB png or a .pdf → "Logo cần là ảnh, tối đa 5 MB", nothing saved', async () => {
    const t = await makeTestDeps();
    const p = await newProject(t);
    const big = await call(t, 'POST', `/projects/${p.id}/logo`, form({}, [{ name: 'logo.png', bytes: png(6 * 1024 * 1024) }], 'file'));
    expect(big.status).toBe(413);
    expect(big.json.error.message_vi).toBe('Logo cần là ảnh, tối đa 5 MB');
    const pdf = await call(t, 'POST', `/projects/${p.id}/logo`, form({}, [{ name: 'logo.pdf', bytes: png(10) }], 'file'));
    expect(pdf.status).toBe(415);
    expect(pdf.json.error.message_vi).toBe('Logo cần là ảnh, tối đa 5 MB');
    expect((await call(t, 'GET', `/projects/${p.id}`)).json.logo_url).toBeNull();
    expect(await t.files.list(`projects/${p.id}/`)).toEqual([]);
  });

  it('AC-13: replacing the logo of a drawn site updates assets/ without calling AI', async () => {
    const t = await makeTestDeps();
    const p = await drawnProject(t);
    await call(t, 'POST', `/projects/${p.id}/logo`, form({}, [{ name: 'Logo.PNG', bytes: png(100) }], 'file'));
    const served = await t.app.request(`/api/projects/${p.id}/site/assets/logo.png`);
    expect(served.status).toBe(200);
    expect(served.headers.get('content-type')).toBe('image/png');
    expect(t.ai.requests).toEqual([]);
  });

  it('AC-22: projects are ordered by updated_at desc and keep last_screen', async () => {
    const t = await makeTestDeps();
    const a = await drawnProject(t, undefined, 'Quán A');
    const b = await newProject(t, 'trien-khai', 'Quán B');
    await call(t, 'PATCH', `/projects/${a.id}`, { last_screen: 'ban-lam-viec' });
    await t.db.update(projects).set({ updatedAt: new Date('2026-11-28T03:00:00Z') }).where(eq(projects.id, a.id));
    const cards = (await call(t, 'GET', '/projects')).json;
    expect(cards.map((c: any) => c.name)).toEqual(['Quán B', 'Quán A']);
    expect(cards[1]).toMatchObject({ last_screen: 'ban-lam-viec', feature_count: 3, thumb_url: `/projects/${a.id}/site/index.html`, status: 'drawn' });
    expect(cards[0]).toMatchObject({ last_screen: 'trien-khai', thumb_url: null, feature_count: 0 });
    const detail = (await call(t, 'GET', `/projects/${a.id}`)).json;
    expect(detail).toMatchObject({ has_site: true, status: 'drawn', last_screen: 'ban-lam-viec' });
    expect(detail.features.map((f: any) => f.id)).toEqual(['menu', 'dat-mon', 'lien-he']);
    expect(b.id).toBeTruthy();
  });

  it('AC-41: rename trims and re-slugs; empty name → 400', async () => {
    const t = await makeTestDeps();
    const p = await newProject(t);
    const r = await call(t, 'PATCH', `/projects/${p.id}`, { name: '  Tiệm Bánh Mì Cô Ba  ' });
    expect(r.json).toMatchObject({ name: 'Tiệm Bánh Mì Cô Ba', slug: 'tiem-banh-mi-co-ba' });
    const empty = await call(t, 'PATCH', `/projects/${p.id}`, { name: '   ' });
    expect(empty.status).toBe(400);
    expect(empty.json.error.code).toBe('VALIDATION');
    expect((await call(t, 'GET', `/projects/${p.id}`)).json.name).toBe('Tiệm Bánh Mì Cô Ba');
  });

  it('AC-42: delete removes rows and stored files; other projects stay', async () => {
    const t = await makeTestDeps();
    await withKey(t);
    const p = await drawnProject(t);
    const other = await drawnProject(t);
    t.ai.push([text('Chào')]);
    await chat(t, p.id, 'create_ui', 'xin chào');
    await call(t, 'POST', `/projects/${p.id}/files`, form({ kind: 'business' }, [{ name: 'a.txt', bytes: new Uint8Array([65]) }]));
    expect((await t.files.list(`projects/${p.id}/`)).length).toBeGreaterThan(0);
    expect((await call(t, 'DELETE', `/projects/${p.id}`)).status).toBe(204);
    expect(await t.files.list(`projects/${p.id}/`)).toEqual([]);
    expect((await call(t, 'GET', `/projects/${p.id}`)).status).toBe(404);
    const counts = await t.pg.query<{ n: number }>(
      `select (select count(*) from messages)::int + (select count(*) from conversations where project_id = $1)::int
        + (select count(*) from site_versions where project_id = $1)::int + (select count(*) from business_files where project_id = $1)::int as n`, [p.id]);
    expect(counts.rows[0].n).toBe(0);
    expect((await call(t, 'GET', '/projects')).json.map((c: any) => c.id)).toEqual([other.id]);
  });

  it('BR-06: unknown project ids → 404 on every project endpoint', async () => {
    const t = await makeTestDeps();
    for (const path of ['', '/conversations/create_ui', '/parts', '/files', '/site/index.html', '/logo']) {
      const r = await call(t, 'GET', `/projects/nope${path}`);
      expect(r.status, path).toBe(404);
      expect(r.json.error.code).toBe('NOT_FOUND');
    }
  });

  it('AC-49: rename and edits bump updated_at', async () => {
    const t = await makeTestDeps();
    const p = await drawnProject(t);
    const u0 = (await call(t, 'GET', `/projects/${p.id}`)).json.updated_at;
    const u1 = (await call(t, 'PATCH', `/projects/${p.id}`, { name: 'Quán mới' })).json.updated_at;
    expect(u1 > u0).toBe(true);
    const r = await call(t, 'POST', `/projects/${p.id}/site/edits`, { op: 'delete', target_ids: ['xem-chan-trang'] });
    expect(r.status).toBe(200);
    const u2 = (await call(t, 'GET', `/projects/${p.id}`)).json.updated_at;
    expect(u2 > u1).toBe(true);
  });

  it('§5: returning to Bàn làm việc from the spec step sets status drawn', async () => {
    const t = await makeTestDeps();
    const p = await drawnProject(t);
    await t.db.update(projects).set({ status: 'spec_ready' }).where(eq(projects.id, p.id));
    const r = await call(t, 'PATCH', `/projects/${p.id}`, { last_screen: 'ban-lam-viec' });
    expect(r.json.status).toBe('drawn');
  });
});
