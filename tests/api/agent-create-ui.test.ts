import { describe, expect, it } from 'vitest';
import { AiError, type AiBlock } from '../../src/api/ports';
import { text, toolUse } from '../../src/api/ai/fake';
import { readText, writeText, type SiteFiles } from '../../src/api/domain';
import { makeTestDeps, type TestDeps } from '../helpers/deps';
import { call, chat, drawnProject, form, messages, newProject, ofType, retry, uploadFrame, withKey } from '../helpers/api';
import { sampleSite } from '../domain/sample-site';

/** One model step that writes every text file of `files` (base.css/hanh-vi.js are already seeded). */
const writeAll = (files: SiteFiles): AiBlock[] =>
  [...files.keys()].filter((k) => k !== 'hanh-vi.js').map((k) => toolUse('write_file', { path: k, content: readText(files, k) }));

const versions = async (t: TestDeps, pid: string) =>
  (await t.pg.query<{ seq: number; cause: string }>('select seq, cause from site_versions where project_id = $1 order by seq', [pid])).rows;

async function setup() {
  const t = await makeTestDeps();
  await withKey(t);
  const p = await newProject(t);
  return { t, p };
}

describe('create_ui agent (A-16, A-17)', () => {
  it('AC-06: no valid key → 424 JSON, no provider call, no message saved', async () => {
    const t = await makeTestDeps();
    const p = await newProject(t);
    const r = await chat(t, p.id, 'create_ui', 'Mình mở quán cà phê');
    expect(r.status).toBe(424);
    expect(r.json.error.code).toBe('NO_VALID_KEY');
    expect(t.ai.requests).toHaveLength(0);
    expect(await messages(t, p.id, 'create_ui')).toEqual([]);
  });

  it('AC-14: the system prompt starts with the exact bytes of grill-ideas-fe.md, then the addendum', async () => {
    const { t, p } = await setup();
    t.ai.push([text('Chào bạn! Quán bạn bán gì?')]);
    const r = await chat(t, p.id, 'create_ui', 'Mình mở quán cà phê');
    expect(r.status).toBe(200);
    const system = t.ai.requests[0].system;
    expect(system.startsWith(`${t.deps.assets.promptCreateUi}\n\n`)).toBe(true);
    const addendum = system.slice(t.deps.assets.promptCreateUi.length);
    for (const s of ['(a)', '(b)', '(c)', '(d)', '(e)', '(f)', 'Triển khai', 'check_site', 'set_frame']) expect(addendum).toContain(s);
    expect(t.ai.requests[0].tools.map((x) => x.name)).toEqual([
      'list_files', 'read_file', 'write_file', 'delete_file', 'check_site', 'set_frame', 'set_project_name', 'request_draw_approval',
    ]);
    expect(t.ai.requests[0].webSearch).toBe(false);
    expect(ofType(r.events, 'text_delta').map((e) => e.data.text).join('')).toBe('Chào bạn! Quán bạn bán gì?');
    expect(r.events.at(-1)!.event).toBe('done');
    const done = ofType(r.events, 'done')[0].data.project;
    expect(done.status).toBe('interviewing_ui');
    const msgs = await messages(t, p.id, 'create_ui');
    expect(msgs.map((m) => [m.role, m.content.text])).toEqual([['user', 'Mình mở quán cà phê'], ['assistant', 'Chào bạn! Quán bạn bán gì?']]);
  });

  it('BR-14 (b): the addendum lists the catalogue with skill ids, and the chosen frame is readable under frames/<code>/', async () => {
    const { t, p } = await setup();
    const f = (await uploadFrame(t, 'ban-hang', { name: 'Quán nước' })).json;
    await call(t, 'PATCH', `/projects/${p.id}`, { frame_id: f.id });
    t.ai.push([toolUse('list_files', {}), toolUse('read_file', { path: 'frames/BH-01/index.html' })], [text('ok')]);
    await chat(t, p.id, 'create_ui', 'bắt đầu');
    const system = t.ai.requests[0].system;
    expect(system).toContain('| BH-01 | Bán hàng | ban-hang | Quán nước |');
    expect(system).toContain('| Cá nhân | gioi-thieu | 0 |');
    expect(system).toContain('`frames/BH-01/`');
    const results = t.ai.requests[1].messages.at(-1)!.content as any[];
    expect(results[0].content).toContain('frames/BH-01/ (khung đã chọn, chỉ đọc)');
    expect(results[0].content).toContain('base.css');
    expect(results[1].content).toContain('data-id="tieu-de"');
    expect(results[1].isError).toBeFalsy();
  });

  it('BR-16: set_frame and set_project_name update the project', async () => {
    const { t, p } = await setup();
    await uploadFrame(t, 'quan-ly');
    t.ai.push([toolUse('set_frame', { code: 'QL-01' }), toolUse('set_project_name', { name: 'Kho Cô Ba' })], [text('ok')]);
    const r = await chat(t, p.id, 'create_ui', 'quản lý kho');
    const proj = ofType(r.events, 'done')[0].data.project;
    expect(proj).toMatchObject({ frame_code: 'QL-01', name: 'Kho Cô Ba', slug: 'kho-co-ba' });
  });

  it('AC-15: features.json with xem-menu xong + dat-mon dang-lam → features_updated and a chip', async () => {
    const { t, p } = await setup();
    const features = [
      { id: 'xem-menu', ten: 'Xem menu', thu_tu: 1, trang_thai: 'xong' },
      { id: 'dat-mon', ten: 'Đặt món', thu_tu: 2, trang_thai: 'dang-lam' },
    ];
    t.ai.push([toolUse('write_file', { path: 'features.json', content: JSON.stringify(features) })], [text('Đã ghi danh sách chức năng.')]);
    const r = await chat(t, p.id, 'create_ui', 'quán cà phê, xem menu và đặt món');
    expect(ofType(r.events, 'features_updated')[0].data.features).toEqual(features);
    const chips = ofType(r.events, 'system_event').map((e) => e.data.message.content.text);
    expect(chips).toEqual(['✅ Đã thêm chức năng: 1. Xem menu · 2. Đặt món']);
    const proj = ofType(r.events, 'done')[0].data.project;
    expect(proj.has_site).toBe(false);
    expect(proj.features.filter((f: any) => f.trang_thai === 'xong').map((f: any) => f.ten)).toEqual(['Xem menu']);
    // The pre-draw working copy persists across turns.
    expect((await call(t, 'GET', `/projects/${p.id}`)).json.features).toEqual(features);
  });

  it('BR-16: an invalid features.json write is rejected as a tool error', async () => {
    const { t, p } = await setup();
    t.ai.push([toolUse('write_file', { path: 'features.json', content: '{oops' })], [text('ok')]);
    await chat(t, p.id, 'create_ui', 'x');
    const res = (t.ai.requests[1].messages.at(-1)!.content as any[])[0];
    expect(res.isError).toBe(true);
    expect(res.content).toContain('features.json không hợp lệ');
  });

  it('AC-16: request_draw_approval → approval_requested event and flag on the assistant message', async () => {
    const { t, p } = await setup();
    t.ai.push([text('Mình tóm tắt xong rồi.'), toolUse('request_draw_approval', {})], [text('Bạn bấm Đồng ý nhé.')]);
    const r = await chat(t, p.id, 'create_ui', 'xong rồi');
    expect(ofType(r.events, 'approval_requested')).toHaveLength(1);
    const last = (await messages(t, p.id, 'create_ui')).at(-1)!;
    expect(last).toMatchObject({ role: 'assistant', content: { text: 'Mình tóm tắt xong rồi.\n\nBạn bấm Đồng ý nhé.', approval_requested: true } });
  });

  it('AC-17: after "Triển khai" a clean draw saves ai_draw and sets status drawn', async () => {
    const { t, p } = await setup();
    t.ai.push(writeAll(sampleSite()), [toolUse('check_site', {})], [text('Vẽ xong rồi!')]);
    const r = await chat(t, p.id, 'create_ui', 'Triển khai');
    expect((t.ai.requests[2].messages.at(-1)!.content as any[])[0].content).toBe('Không có lỗi');
    expect(ofType(r.events, 'site_updated')[0].data).toEqual({ version_seq: 1, cause: 'ai_draw', drawn: true });
    const proj = ofType(r.events, 'done')[0].data.project;
    expect(proj).toMatchObject({ status: 'drawn', has_site: true, site_version_seq: 1, last_screen: 'ban-lam-viec', can_undo: false });
    expect(await versions(t, p.id)).toEqual([{ seq: 1, cause: 'ai_draw' }]);
    expect(await (await t.app.request(`/api/projects/${p.id}/site/hanh-vi.js`)).text()).toBe(t.deps.assets.siteHanhViJs);
    expect(t.ai.requests).toHaveLength(3);
    expect(await t.files.get(`projects/${p.id}/draft.json`)).toBeNull();
  });

  it('AC-18: still failing after 3 fix rounds → site saved anyway with the chip', async () => {
    const { t, p } = await setup();
    const broken = sampleSite();
    writeText(broken, 'index.html', readText(broken, 'index.html')!.replace('</section>', '<p data-id="xem-chan-trang">trùng</p></section>'));
    t.ai.push(writeAll(broken), [text('Xong')], [text('Sửa 1')], [text('Sửa 2')], [text('Sửa 3')]);
    const r = await chat(t, p.id, 'create_ui', 'Triển khai');
    expect(t.ai.requests).toHaveLength(5);
    expect(JSON.stringify(t.ai.requests[2].messages.at(-1))).toContain('Trùng data-id: xem-chan-trang');
    expect(await versions(t, p.id)).toEqual([{ seq: 1, cause: 'ai_draw' }]);
    const chips = ofType(r.events, 'system_event').map((e) => e.data.message.content.text);
    expect(chips).toContain('Có vài chỗ chưa chuẩn, bạn cứ nhắn AI sửa');
    expect(ofType(r.events, 'done')[0].data.project.status).toBe('drawn');
  });

  it('AC-18: a fix round that cleans the site saves without the chip', async () => {
    const { t, p } = await setup();
    const broken = sampleSite();
    const html = readText(broken, 'index.html')!;
    writeText(broken, 'index.html', html.replace('</section>', '<p data-id="xem-chan-trang">trùng</p></section>'));
    t.ai.push(writeAll(broken), [text('Xong')], [toolUse('write_file', { path: 'index.html', content: html })], [text('Đã sửa')]);
    const r = await chat(t, p.id, 'create_ui', 'Triển khai');
    expect(ofType(r.events, 'system_event').map((e) => e.data.message.content.text)).not.toContain('Có vài chỗ chưa chuẩn, bạn cứ nhắn AI sửa');
    expect(ofType(r.events, 'site_updated')).toHaveLength(1);
  });

  it('UC-07: a chat change after drawing saves ai_edit_global', async () => {
    const t = await makeTestDeps();
    await withKey(t);
    const p = await drawnProject(t);
    const html = readText(sampleSite(), 'index.html')!.replace('Menu hôm nay', 'Menu mới');
    t.ai.push([toolUse('write_file', { path: 'index.html', content: html })], [text('Đã đổi tiêu đề')]);
    const r = await chat(t, p.id, 'create_ui', 'đổi tiêu đề menu');
    expect(ofType(r.events, 'site_updated')[0].data).toEqual({ version_seq: 2, cause: 'ai_edit_global', drawn: false });
    expect(await (await t.app.request(`/api/projects/${p.id}/site/index.html`)).text()).toContain('Menu mới');
    expect(t.ai.requests[0].system).toContain('Trạng thái: giao diện đã được vẽ.');
  });

  it('AC-19: busy → retry chip + AI_BUSY; retry re-runs the turn without duplicating the user message', async () => {
    const { t, p } = await setup();
    t.ai.push(new AiError('busy', 'overloaded_error', 529));
    const r = await chat(t, p.id, 'create_ui', 'Mình bán bánh mì');
    expect(ofType(r.events, 'error')[0].data).toEqual({ code: 'AI_BUSY', message_vi: 'AI đang bận, thử lại sau ít phút' });
    let msgs = await messages(t, p.id, 'create_ui');
    expect(msgs.map((m) => [m.role, m.content.text, m.content.retry])).toEqual([
      ['user', 'Mình bán bánh mì', undefined], ['system_event', 'AI đang bận, thử lại sau ít phút', true],
    ]);
    t.ai.push([text('Chào bạn!')]);
    const again = await retry(t, p.id, 'create_ui');
    expect(again.status).toBe(200);
    expect(ofType(again.events, 'done')).toHaveLength(1);
    msgs = await messages(t, p.id, 'create_ui');
    expect(msgs.map((m) => [m.role, m.content.text])).toEqual([['user', 'Mình bán bánh mì'], ['assistant', 'Chào bạn!']]);
    const sent = t.ai.requests[1].messages;
    expect(sent).toHaveLength(1);
    expect(sent[0].content).toEqual([{ type: 'text', text: 'Mình bán bánh mì' }]);
  });

  it('AC-07: a 401 mid-turn sets the key invalid, streams NO_VALID_KEY, saves no assistant message', async () => {
    const { t, p } = await setup();
    t.ai.push([text('Để mình xem'), toolUse('list_files', {})], new AiError('auth', 'invalid x-api-key', 401));
    const r = await chat(t, p.id, 'create_ui', 'x');
    expect(ofType(r.events, 'error')[0].data.code).toBe('NO_VALID_KEY');
    expect(r.events.at(-1)!.event).toBe('done');
    expect((await call(t, 'GET', '/settings')).json.api_key_status).toBe('invalid');
    expect((await messages(t, p.id, 'create_ui')).map((m) => m.role)).toEqual(['user']);
    expect((await chat(t, p.id, 'create_ui', 'lại')).status).toBe(424);
  });

  it('UC-07 E3: a network drop keeps the partial text marked interrupted', async () => {
    const { t, p } = await setup();
    t.ai.push({ blocks: [text('Quán bạn tên là')], throwAfter: new AiError('network', 'socket closed') });
    const r = await chat(t, p.id, 'create_ui', 'x');
    expect(ofType(r.events, 'error')[0].data.code).toBe('AI_ERROR');
    const last = (await messages(t, p.id, 'create_ui')).at(-1)!;
    expect(last).toMatchObject({ role: 'assistant', content: { text: 'Quán bạn tên là', interrupted: true } });
    t.ai.push([text('Quán bạn tên là gì?')]);
    await retry(t, p.id, 'create_ui');
    expect((await messages(t, p.id, 'create_ui')).map((m) => [m.role, m.content.interrupted])).toEqual([['user', undefined], ['assistant', undefined]]);
  });

  it('AC-20: write_file("../x.txt") and absolute paths are rejected; nothing written outside the site', async () => {
    const { t, p } = await setup();
    const other = await newProject(t);
    t.ai.push([
      toolUse('write_file', { path: '../x.txt', content: 'x' }),
      toolUse('write_file', { path: '/etc/x.txt', content: 'x' }),
      toolUse('write_file', { path: 'C:/x.txt', content: 'x' }),
      toolUse('read_file', { path: `../../projects/${other.id}/draft.json` }),
      toolUse('write_file', { path: 'features/../../x.txt', content: 'x' }),
    ], [text('ok')]);
    await chat(t, p.id, 'create_ui', 'x');
    const results = t.ai.requests[1].messages.at(-1)!.content as any[];
    expect(results.map((r) => r.isError)).toEqual([true, true, true, true, true]);
    expect([...t.files.map.keys()].filter((k) => !k.startsWith(`projects/${p.id}/`) && !k.startsWith('frames/'))).toEqual([]);
    expect(await t.files.get(`projects/${p.id}/draft.json`)).toBeNull();
  });

  it('AC-21: a turn that reaches 40 tool calls ends with the chip', async () => {
    const { t, p } = await setup();
    for (let i = 0; i < 45; i++) t.ai.push([toolUse('list_files', {})]);
    const r = await chat(t, p.id, 'create_ui', 'x');
    expect(t.ai.requests).toHaveLength(40);
    expect(ofType(r.events, 'system_event').map((e) => e.data.message.content.text)).toEqual(["AI cần thêm lượt, bạn nhắn 'tiếp' nhé"]);
  });

  it('AC-13: the uploaded logo is attached to the next turn as an image and copied into the site', async () => {
    const { t, p } = await setup();
    const png = new Uint8Array([137, 80, 78, 71, 1, 2, 3]);
    await call(t, 'POST', `/projects/${p.id}/logo`, form({}, [{ name: 'logo.png', bytes: png }], 'file'));
    t.ai.push([toolUse('list_files', {})], [text('Logo đẹp!')], [text('Tiếp nhé')]);
    await chat(t, p.id, 'create_ui', 'đây là logo');
    const first = t.ai.requests[0].messages[0].content;
    expect(first.find((b) => b.type === 'image')).toEqual({ type: 'image', mediaType: 'image/png', dataBase64: btoa(String.fromCharCode(...png)) });
    expect((t.ai.requests[1].messages.at(-1)!.content as any[])[0].content).toContain('assets/logo.png');
    expect((await messages(t, p.id, 'create_ui'))[0].content.attachments).toEqual([{ kind: 'image', name: 'logo.png' }]);
    await chat(t, p.id, 'create_ui', 'tiếp');
    expect(JSON.stringify(t.ai.requests[2].messages)).not.toContain('"image"');
  });

  it('AC-39 (create_ui): earlier user/assistant texts are replayed as plain turns', async () => {
    const { t, p } = await setup();
    t.ai.push([text('Câu 1?')], [text('Câu 2?')]);
    await chat(t, p.id, 'create_ui', 'Trả lời 1');
    await chat(t, p.id, 'create_ui', 'Trả lời 2');
    expect(t.ai.requests[1].messages).toEqual([
      { role: 'user', content: [{ type: 'text', text: 'Trả lời 1' }] },
      { role: 'assistant', content: [{ type: 'text', text: 'Câu 1?' }] },
      { role: 'user', content: [{ type: 'text', text: 'Trả lời 2' }] },
    ]);
  });

  it('AC-46 (conversations): project A messages never show under project B', async () => {
    const { t, p } = await setup();
    const b = await newProject(t);
    t.ai.push([text('Chào A')]);
    await chat(t, p.id, 'create_ui', 'tin của A');
    expect(await messages(t, b.id, 'create_ui')).toEqual([]);
    expect(await messages(t, b.id, 'spec')).toEqual([]);
    expect((await call(t, 'GET', `/projects/${b.id}/conversations/khac`)).status).toBe(404);
  });
});
