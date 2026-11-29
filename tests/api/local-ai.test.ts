import { describe, expect, it } from 'vitest';
import { AiError } from '../../src/api/ports';
import { text, toolUse } from '../../src/api/ai/fake';
import { readText, writeText } from '../../src/api/domain';
import { makeTestDeps, type TestDeps } from '../helpers/deps';
import { bytesOf, call, drawnProject, form, newProject, unzipText, withKey, zipOf } from '../helpers/api';
import { sampleSite } from '../domain/sample-site';

const page = async (t: TestDeps, pid: string, f = 'index.html') => (await t.app.request(`/api/projects/${pid}/site/${f}`)).text();
const userText = (t: TestDeps, i: number) => t.ai.requests[i].messages[0].content.map((b: any) => b.text ?? '').join('\n');

const NEW_GRID = '<div class="xem-luoi" data-id="xem-luoi-mon" data-feature="menu"><div class="xem-the" data-id="xem-mon-moi" data-feature="menu">Món mới</div></div>';
const OUT_OF_SCOPE = [
  { id: 'xem-luoi-mon', html: NEW_GRID },
  { id: 'xem-chan-trang', html: '<div data-id="xem-chan-trang">đổi</div>' },
];

describe('AI edit of selected blocks (A-20)', () => {
  it('UC-12: an in-scope result is saved as ai_edit_block', async () => {
    const t = await makeTestDeps();
    await withKey(t);
    const p = await drawnProject(t);
    t.ai.push([toolUse('submit_result', { blocks: [{ id: 'xem-luoi-mon', html: NEW_GRID }], css: '.xem-luoi { gap: 8px; }' })]);
    const r = await call(t, 'POST', `/projects/${p.id}/site/ai-edit`, { target_ids: ['xem-luoi-mon'], request: 'Chỉ giữ một món' });
    expect(r.status).toBe(200);
    expect(r.json.version_seq).toBe(2);
    expect(await page(t, p.id)).toContain('Món mới');
    expect(await page(t, p.id, 'base.css')).toContain('.xem-luoi { gap: 8px; }');
    const cause = await t.pg.query<{ cause: string }>('select cause from site_versions where project_id = $1 and seq = 2', [p.id]);
    expect(cause.rows[0].cause).toBe('ai_edit_block');
  });

  it('UC-12: the AI payload holds only the selected blocks, :root vars, class list and the request', async () => {
    const t = await makeTestDeps();
    await withKey(t);
    const p = await drawnProject(t);
    t.ai.push([toolUse('submit_result', { blocks: [{ id: 'xem-luoi-mon', html: NEW_GRID }] })]);
    await call(t, 'POST', `/projects/${p.id}/site/ai-edit`, { target_ids: ['xem-luoi-mon'], request: 'Đổi thành 3 cột' });
    const req = t.ai.requests[0];
    const sent = userText(t, 0);
    expect(req.tools.map((x) => x.name)).toEqual(['submit_result']);
    expect(req.messages).toHaveLength(1);
    expect(sent).toContain('Đổi thành 3 cột');
    expect(sent).toContain('data-id="xem-mon-bac-xiu"');
    expect(sent).toContain('--mau-chinh');
    expect(sent).toContain('.nut');
    expect(sent).not.toContain('xem-chan-trang');
    expect(sent).not.toContain('xem-phan-dat-mon');
    expect(sent).not.toContain('hanh-vi');
  });

  it('AC-28: output touching xem-chan-trang is rejected, retried once, then 502 with the site unchanged', async () => {
    const t = await makeTestDeps();
    await withKey(t);
    const p = await drawnProject(t);
    const before = await page(t, p.id);
    t.ai.push([toolUse('submit_result', { blocks: OUT_OF_SCOPE })], [toolUse('submit_result', { blocks: OUT_OF_SCOPE })]);
    const r = await call(t, 'POST', `/projects/${p.id}/site/ai-edit`, { target_ids: ['xem-luoi-mon'], request: 'Sửa lưới' });
    expect(r.status).toBe(502);
    expect(r.json.error).toEqual({ code: 'AI_ERROR', message_vi: 'AI chưa sửa được, bạn thử nói cách khác nhé' });
    expect(t.ai.requests).toHaveLength(2);
    expect(JSON.stringify(t.ai.requests[1].messages.at(-1))).toContain('bị từ chối');
    expect(await page(t, p.id)).toBe(before);
    expect((await call(t, 'GET', `/projects/${p.id}`)).json.site_version_seq).toBe(1);
  });

  it('AC-28: the retry can succeed', async () => {
    const t = await makeTestDeps();
    await withKey(t);
    const p = await drawnProject(t);
    t.ai.push([toolUse('submit_result', { blocks: OUT_OF_SCOPE })], [toolUse('submit_result', { blocks: [OUT_OF_SCOPE[0]] })]);
    const r = await call(t, 'POST', `/projects/${p.id}/site/ai-edit`, { target_ids: ['xem-luoi-mon'], request: 'Sửa lưới' });
    expect(r.status).toBe(200);
  });

  it('BR-04: no valid key → 424 before any provider call; auth error → 424 and status invalid', async () => {
    const t = await makeTestDeps();
    const p = await drawnProject(t);
    const r = await call(t, 'POST', `/projects/${p.id}/site/ai-edit`, { target_ids: ['xem-luoi-mon'], request: 'x' });
    expect(r.status).toBe(424);
    expect(r.json.error.code).toBe('NO_VALID_KEY');
    expect(t.ai.requests).toHaveLength(0);
    await withKey(t);
    t.ai.push(new AiError('auth', 'invalid x-api-key', 401));
    expect((await call(t, 'POST', `/projects/${p.id}/site/ai-edit`, { target_ids: ['xem-luoi-mon'], request: 'x' })).status).toBe(424);
    expect((await call(t, 'GET', '/settings')).json.api_key_status).toBe('invalid');
  });

  it('AC-19 (local): busy → 429 AI_BUSY', async () => {
    const t = await makeTestDeps();
    await withKey(t);
    const p = await drawnProject(t);
    t.ai.push(new AiError('busy', 'overloaded', 529));
    const r = await call(t, 'POST', `/projects/${p.id}/site/ai-edit`, { target_ids: ['xem-luoi-mon'], request: 'x' });
    expect(r.status).toBe(429);
    expect(r.json.error).toEqual({ code: 'AI_BUSY', message_vi: 'AI đang bận, thử lại sau ít phút' });
  });
});

describe('parts (A-24..A-28)', () => {
  const PART = { name: 'Hộp khuyến mãi', icon: '🎁', html: '<div class="the" data-id="hop-km"><b data-id="hop-km-chu">Giảm 10%</b></div>', css: '.the.km { color: var(--mau-dam); }' };

  it('A-24: built-in parts come from the shipped assets', async () => {
    const t = await makeTestDeps();
    const parts = (await call(t, 'GET', '/builtin-parts')).json;
    expect(parts.map((x: any) => x.id)).toEqual(['chu', 'anh', 'nut', 'the-mon', 'bang-gia', 'o-dien', 'ban-do', 'cam-nhan']);
    expect(parts[3]).toMatchObject({ name: 'Thẻ món', icon: '🍰' });
  });

  it('UC-16: AI-created part is saved as ai_created with the AI name', async () => {
    const t = await makeTestDeps();
    await withKey(t);
    const p = await drawnProject(t);
    t.ai.push([text('Đây'), toolUse('submit_part', PART)]);
    const r = await call(t, 'POST', `/projects/${p.id}/parts/ai`, { description: 'hộp khuyến mãi' });
    expect(r.status).toBe(201);
    expect(r.json).toMatchObject({ name: 'Hộp khuyến mãi', icon: '🎁', origin: 'ai_created', html: PART.html });
    expect((await call(t, 'GET', `/projects/${p.id}/parts`)).json).toHaveLength(1);
    expect(userText(t, 0)).toContain('hộp khuyến mãi');
  });

  it('BR-17: a part whose CSS uses unknown variables is retried, then 502', async () => {
    const t = await makeTestDeps();
    await withKey(t);
    const p = await drawnProject(t);
    const bad = { ...PART, css: '.km { color: var(--khong-co); }' };
    t.ai.push([toolUse('submit_part', bad)], [toolUse('submit_part', bad)]);
    expect((await call(t, 'POST', `/projects/${p.id}/parts/ai`, { description: 'x' })).status).toBe(502);
    expect((await call(t, 'GET', `/projects/${p.id}/parts`)).json).toEqual([]);
  });

  it('AC-34: export from project 1, import into project 2 → imported part using project 2 variables', async () => {
    const t = await makeTestDeps();
    await withKey(t);
    const p1 = await drawnProject(t);
    t.ai.push([toolUse('submit_part', PART)]);
    const created = (await call(t, 'POST', `/projects/${p1.id}/parts/ai`, { description: 'km' })).json;
    const dl = await t.app.request(`/api/projects/${p1.id}/parts/${created.id}/download`);
    expect(dl.headers.get('content-disposition')).toContain('hop-khuyen-mai.zip');
    const zipBytes = await bytesOf(dl);
    const zip = unzipText(zipBytes);
    expect(Object.keys(zip).sort()).toEqual(['part.css', 'part.html', 'part.json']);
    expect(JSON.parse(zip['part.json'])).toEqual({ format: 'webnocode-part', version: 1, name: 'Hộp khuyến mãi', icon: '🎁' });

    const site2 = sampleSite();
    writeText(site2, 'base.css', readText(site2, 'base.css')!.replace(':root {', ':root {\n  --mau-rieng: #123456;'));
    const p2 = await drawnProject(t, site2);
    t.ai.push([toolUse('submit_part', { ...PART, css: '.km { color: var(--mau-rieng); }' })]);
    const imp = await call(t, 'POST', `/projects/${p2.id}/parts/import`, form({}, [{ name: 'hop.zip', bytes: zipBytes }], 'file'));
    expect(imp.status).toBe(201);
    expect(imp.json).toMatchObject({ origin: 'imported', name: 'Hộp khuyến mãi', css: '.km { color: var(--mau-rieng); }' });
    expect(userText(t, 1)).toContain('--mau-rieng');
    expect(userText(t, 1)).toContain('Giảm 10%');
    expect((await call(t, 'GET', `/projects/${p2.id}/parts`)).json.map((x: any) => x.origin)).toEqual(['imported']);
  });

  it('AC-34: a random zip → 400 NOT_A_PART with no AI call', async () => {
    const t = await makeTestDeps();
    await withKey(t);
    const p = await newProject(t);
    for (const bytes of [zipOf({ 'a.txt': 'x' }), zipOf({ 'part.json': '{"format":"other","version":1,"name":"x"}', 'part.html': '<div></div>' }), new Uint8Array([1, 2, 3])]) {
      const r = await call(t, 'POST', `/projects/${p.id}/parts/import`, form({}, [{ name: 'x.zip', bytes }], 'file'));
      expect(r.status).toBe(400);
      expect(r.json.error).toEqual({ code: 'NOT_A_PART', message_vi: 'File này không phải phần của webNOcode' });
    }
    expect(t.ai.requests).toEqual([]);
  });

  it('AC-46 (parts): custom parts of project A never show under project B', async () => {
    const t = await makeTestDeps();
    await withKey(t);
    const a = await drawnProject(t);
    const b = await drawnProject(t);
    t.ai.push([toolUse('submit_part', PART)]);
    const part = (await call(t, 'POST', `/projects/${a.id}/parts/ai`, { description: 'km' })).json;
    expect((await call(t, 'GET', `/projects/${b.id}/parts`)).json).toEqual([]);
    expect((await call(t, 'GET', `/projects/${b.id}/parts/${part.id}/download`)).status).toBe(404);
    const ins = await call(t, 'POST', `/projects/${b.id}/site/edits`, {
      op: 'insert_part', target_ids: [], payload: { part: { source: 'custom', id: part.id }, parent_id: 'trang-chu', before_id: null },
    });
    expect(ins.status).toBe(400);
  });
});
