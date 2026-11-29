import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { frames } from '../../src/api/db/schema';
import { seed } from '../../src/api/app';
import { readText } from '../../src/api/domain';
import { currentSiteFiles } from '../../src/api/services/site';
import { reloadProject } from '../../src/api/services/projects';
import { makeTestDeps } from '../helpers/deps';
import { call, drawnProject, FRAME_HTML, uploadFrame, zipOf } from '../helpers/api';

describe('seed (AC-40)', () => {
  it('AC-40: empty DB → 5 frame groups, settings none, 8 built-in parts, both prompts, 0 frames', async () => {
    const t = await makeTestDeps();
    await seed(t.deps); // idempotent
    const groups = (await call(t, 'GET', '/frame-groups')).json;
    expect(groups.map((g: any) => [g.code_prefix, g.slug, g.name_vi, g.icon])).toEqual([
      ['BH', 'ban-hang', 'Bán hàng', '🛒'], ['QL', 'quan-ly', 'Quản lý', '📊'], ['CN', 'ca-nhan', 'Cá nhân', '🙂'],
      ['DL', 'dat-lich', 'Đặt lịch', '📅'], ['LP', 'landing', 'Landing page', '📣'],
    ]);
    expect((await call(t, 'GET', '/settings')).json).toEqual({ api_key_status: 'none', last4: null });
    expect((await call(t, 'GET', '/builtin-parts')).json).toHaveLength(8);
    expect(t.deps.assets.promptCreateUi).toContain('# grill-ideas-fe');
    expect(t.deps.assets.promptSpec.length).toBeGreaterThan(1000);
    expect((await call(t, 'GET', '/frames')).json).toEqual([]);
  });
});

describe('frames (A-04..A-08)', () => {
  it('AC-08: group filter returns only that group', async () => {
    const t = await makeTestDeps();
    await uploadFrame(t, 'ban-hang');
    await uploadFrame(t, 'quan-ly', { name: 'Kho' });
    const ql = (await call(t, 'GET', '/frames?group=quan-ly')).json;
    expect(ql.map((f: any) => f.code)).toEqual(['QL-01']);
  });

  it('AC-09: an empty group returns no frames', async () => {
    const t = await makeTestDeps();
    await uploadFrame(t, 'ban-hang');
    expect((await call(t, 'GET', '/frames?group=ca-nhan')).json).toEqual([]);
  });

  it('AC-43: BH-01 + deleted BH-02 → next Bán hàng frame is BH-03', async () => {
    const t = await makeTestDeps();
    await uploadFrame(t, 'ban-hang');
    const second = await uploadFrame(t, 'ban-hang');
    expect(second.json.code).toBe('BH-02');
    expect((await call(t, 'DELETE', `/frames/${second.json.id}`)).status).toBe(204);
    expect((await call(t, 'GET', '/frames/next-code?group=ban-hang')).json).toEqual({ code: 'BH-03' });
    const third = await uploadFrame(t, 'ban-hang');
    expect(third.status).toBe(201);
    expect(third.json.code).toBe('BH-03');
    expect((await call(t, 'GET', '/frames/next-code?group=dat-lich')).json).toEqual({ code: 'DL-01' });
  });

  it('AC-44: zip without index.html is rejected', async () => {
    const t = await makeTestDeps();
    const r = await uploadFrame(t, 'ban-hang', { zip: zipOf({ 'readme.txt': 'x' }) });
    expect(r.status).toBe(400);
    expect(r.json.error.message_vi).toBe('File khung phải có index.html');
  });

  it('AC-44: index.html inside exactly one top folder is accepted and unwrapped', async () => {
    const t = await makeTestDeps();
    const r = await uploadFrame(t, 'ban-hang', { zip: zipOf({ 'khung-ca-phe/index.html': FRAME_HTML, 'khung-ca-phe/a.css': 'x' }) });
    expect(r.status).toBe(201);
    const page = await t.app.request(`/api/frames/${r.json.id}/preview/index.html`);
    expect(page.headers.get('content-type')).toContain('text/html');
    expect(await page.text()).toBe(FRAME_HTML);
    expect((await t.app.request(`/api/frames/${r.json.id}/preview/a.css`)).headers.get('content-type')).toContain('text/css');
    const two = await uploadFrame(t, 'ban-hang', { zip: zipOf({ 'a/index.html': FRAME_HTML, 'b/x.css': 'x' }) });
    expect(two.json.error.message_vi).toBe('File khung phải có index.html');
  });

  it('AC-44: a zip entry ../evil is rejected and nothing is stored', async () => {
    const t = await makeTestDeps();
    const r = await uploadFrame(t, 'ban-hang', { zip: zipOf({ 'index.html': FRAME_HTML, '../evil': 'x' }) });
    expect(r.status).toBe(400);
    expect(await t.files.list('frames/')).toEqual([]);
    expect((await call(t, 'GET', '/frames')).json).toEqual([]);
    const abs = await uploadFrame(t, 'ban-hang', { zip: zipOf({ 'index.html': FRAME_HTML, '/etc/evil': 'x' }) });
    expect(abs.status).toBe(400);
  });

  it('AC-44: a 21 MB zip → "File khung tối đa 20 MB"', async () => {
    const t = await makeTestDeps();
    const r = await uploadFrame(t, 'ban-hang', { zip: new Uint8Array(21 * 1024 * 1024) });
    expect(r.status).toBe(413);
    expect(r.json.error.message_vi).toBe('File khung tối đa 20 MB');
  });

  it('UC-22: missing fields are rejected with a field message', async () => {
    const t = await makeTestDeps();
    expect((await uploadFrame(t, 'ban-hang', { name: ' ' })).json.error.message_vi).toBe('Bạn chưa đặt tên khung');
    expect((await uploadFrame(t, 'ban-hang', { description: '' })).json.error.message_vi).toBe('Bạn chưa viết mô tả ngắn cho khung');
    expect((await uploadFrame(t, 'nope')).status).toBe(400);
    expect((await uploadFrame(t, 'ban-hang', { fileName: 'khung.rar' })).status).toBe(415);
  });

  it('AC-45: deleting BH-01 hides it but keeps the project drawn from it unchanged', async () => {
    const t = await makeTestDeps();
    const f = (await uploadFrame(t, 'ban-hang')).json;
    const p = await drawnProject(t);
    const before = readText((await currentSiteFiles(t.deps, await reloadProject(t.deps, p.id)))!, 'index.html');
    expect((await call(t, 'DELETE', `/frames/${f.id}`)).status).toBe(204);
    expect((await call(t, 'GET', '/frames')).json).toEqual([]);
    expect((await call(t, 'GET', '/frames?group=ban-hang')).json).toEqual([]);
    const after = readText((await currentSiteFiles(t.deps, await reloadProject(t.deps, p.id)))!, 'index.html');
    expect(after).toBe(before);
  });

  it('AC-52: frames in a group are ordered by code (BH-01 before BH-03)', async () => {
    const t = await makeTestDeps();
    const a = (await uploadFrame(t, 'ban-hang')).json;
    const b = (await uploadFrame(t, 'ban-hang')).json;
    const c = (await uploadFrame(t, 'ban-hang')).json;
    // The oldest row carries BH-03 and the newest BH-01, so the order must come from the code.
    await t.db.update(frames).set({ code: 'BH-99' }).where(eq(frames.id, a.id));
    await t.db.update(frames).set({ code: 'BH-01' }).where(eq(frames.id, c.id));
    await t.db.update(frames).set({ code: 'BH-03' }).where(eq(frames.id, a.id));
    await call(t, 'DELETE', `/frames/${b.id}`);
    const codes = (await call(t, 'GET', '/frames?group=ban-hang')).json.map((x: any) => x.code);
    expect(codes).toEqual(['BH-01', 'BH-03']);
  });

  it('A-04: thumb_url points at the frame preview', async () => {
    const t = await makeTestDeps();
    const f = (await uploadFrame(t, 'landing')).json;
    expect(f).toMatchObject({ code: 'LP-01', group: 'landing', name: 'Quán cà phê', thumb_url: `/frames/${f.id}/preview/index.html` });
  });
});
