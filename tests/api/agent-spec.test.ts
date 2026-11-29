import { describe, expect, it } from 'vitest';
import { AiError } from '../../src/api/ports';
import { text, toolUse } from '../../src/api/ai/fake';
import { makeTestDeps, type TestDeps } from '../helpers/deps';
import { call, chat, drawnProject, enc, form, messages, newProject, ofType, retry, withKey, zipOf } from '../helpers/api';
import { xlsxBytes } from '../helpers/office';

const upload = (t: TestDeps, pid: string, files: { name: string; bytes: Uint8Array }[], kind = 'business') =>
  call(t, 'POST', `/projects/${pid}/files`, form({ kind }, files));

async function setup(name = 'Cà phê Gió Biển') {
  const t = await makeTestDeps();
  await withKey(t);
  const p = await newProject(t, 'trien-khai', name);
  return { t, p };
}

describe('spec agent (BR-21..BR-23)', () => {
  it('AC-51: system prompt starts with grill-ideas.md bytes + addendum; tools limited; web search on', async () => {
    const { t, p } = await setup();
    t.ai.push([text('Chào bạn, kể mình nghe ý tưởng nhé')]);
    const r = await chat(t, p.id, 'spec', 'Mình muốn làm web quản lý quán');
    expect(r.status).toBe(200);
    const req = t.ai.requests[0];
    expect(req.system.startsWith(`${t.deps.assets.promptSpec}\n\n`)).toBe(true);
    const addendum = req.system.slice(t.deps.assets.promptSpec.length);
    for (const s of ['`ui/`', '`files/`', 'write_spec', 'ideas_ca-phe-gio-bien.md', '3–5']) expect(addendum).toContain(s);
    expect(req.tools.map((x) => x.name)).toEqual(['list_files', 'read_file', 'write_spec', 'set_project_name']);
    expect(req.webSearch).toBe(true);
    expect(ofType(r.events, 'done')[0].data.project.status).toBe('spec_interview');
  });

  it('AC-38: write_spec saves ideas_<slug>.md, status spec_ready, download returns exactly that content', async () => {
    const { t, p } = await setup();
    const content = '# Cà phê Gió Biển\n\n## 1. Summary\nQuản lý đơn.\n';
    t.ai.push([text('Mình viết đặc tả đây.'), toolUse('write_spec', { content })], [text('Xong rồi, bạn tải về nhé.')]);
    const r = await chat(t, p.id, 'spec', 'Viết đặc tả đi');
    const ready = ofType(r.events, 'spec_ready')[0].data;
    expect(ready.file_name).toBe('ideas_ca-phe-gio-bien.md');
    expect(ofType(r.events, 'done')[0].data.project.status).toBe('spec_ready');
    const last = (await messages(t, p.id, 'spec')).at(-1)!;
    expect(last.content.spec).toEqual({ id: ready.spec_id, file_name: 'ideas_ca-phe-gio-bien.md' });
    const dl = await t.app.request(`/api/projects/${p.id}/specs/${ready.spec_id}/download`);
    expect(dl.headers.get('content-type')).toBe('text/markdown; charset=utf-8');
    expect(dl.headers.get('content-disposition')).toContain('ideas_ca-phe-gio-bien.md');
    expect(await dl.text()).toBe(content);
    expect((await call(t, 'GET', `/projects/${p.id}/specs`)).json).toHaveLength(1);
    const other = await newProject(t);
    expect((await t.app.request(`/api/projects/${other.id}/specs/${ready.spec_id}/download`)).status).toBe(404);
    // Continuing the chat after a spec goes back to spec_interview (§5).
    t.ai.push([text('ok')]);
    const again = await chat(t, p.id, 'spec', 'thêm một ý');
    expect(ofType(again.events, 'done')[0].data.project.status).toBe('spec_interview');
  });

  it('AC-39: 6 saved messages are returned on reopen and the next turn includes the full history', async () => {
    const { t, p } = await setup();
    t.ai.push([text('Hỏi 1')], [text('Hỏi 2')], [text('Hỏi 3')]);
    for (const m of ['Đáp 1', 'Đáp 2', 'Đáp 3']) await chat(t, p.id, 'spec', m);
    const saved = await messages(t, p.id, 'spec');
    expect(saved).toHaveLength(6);
    t.ai.push([text('Hỏi 4')]);
    await chat(t, p.id, 'spec', 'Đáp 4');
    const sent = t.ai.requests[3].messages.map((m) => [m.role, (m.content[0] as any).text]);
    expect(sent).toEqual([
      ['user', 'Đáp 1'], ['assistant', 'Hỏi 1'], ['user', 'Đáp 2'], ['assistant', 'Hỏi 2'], ['user', 'Đáp 3'], ['assistant', 'Hỏi 3'], ['user', 'Đáp 4'],
    ]);
  });

  it('BR-23: new files are attached on the first turn after upload (image, pdf, sheet text) and marked sent', async () => {
    const { t, p } = await setup();
    await upload(t, p.id, [{ name: 'giao-dien.zip', bytes: zipOf({ 'site/index.html': '<h1 data-id="a">Gió Biển</h1>', 'site/features.json': '[]' }) }], 'ui_zip');
    await upload(t, p.id, [
      { name: 'phieu.png', bytes: new Uint8Array([137, 80, 78, 71]) },
      { name: 'quy-dinh.pdf', bytes: enc('%PDF-1.4') },
      { name: 'menu.xlsx', bytes: xlsxBytes({ Menu: [['Món', 'Giá'], ['Bạc xỉu', 32000]] }) },
    ]);
    t.ai.push([text('Mình đã xem file.')]);
    const r = await chat(t, p.id, 'spec', 'Đây là file của mình');
    const content = t.ai.requests[0].messages[0].content;
    expect(content.map((b) => b.type)).toEqual(['text', 'text', 'image', 'text', 'document', 'text', 'text', 'text']);
    expect((content.at(-2) as any).text).toContain('📎 Đã gửi cho AI 4 file');
    expect(JSON.stringify(content)).toContain('Bạc xỉu,32000');
    expect(content.at(-1)).toEqual({ type: 'text', text: 'Đây là file của mình' });
    const chips = ofType(r.events, 'system_event').map((e) => e.data.message.content.text);
    expect(chips).toEqual(['📎 Đã gửi cho AI 4 file: giao-dien.zip, phieu.png, quy-dinh.pdf, menu.xlsx']);
    const files = (await call(t, 'GET', `/projects/${p.id}/files`)).json;
    expect(files.every((f: any) => f.sent_to_ai)).toBe(true);
    expect((await messages(t, p.id, 'spec'))[1].content.attachments).toHaveLength(4);
    t.ai.push([text('Tiếp')]);
    await chat(t, p.id, 'spec', 'tiếp');
    expect(JSON.stringify(t.ai.requests[1].messages)).not.toContain('"image"');
  });

  it('BR-21: read_file works on ui/ and files/; anything else is rejected', async () => {
    const { t, p } = await setup();
    const other = await drawnProject(t);
    await upload(t, p.id, [{ name: 'giao-dien.zip', bytes: zipOf({ 'site/index.html': '<h1 data-id="a">Gió Biển</h1>' }) }], 'ui_zip');
    await upload(t, p.id, [{ name: 'ghi-chu.md', bytes: enc('# Ghi chú\nMở cửa 6h') }]);
    t.ai.push([
      toolUse('list_files', {}),
      toolUse('read_file', { path: 'ui/index.html' }),
      toolUse('read_file', { path: 'files/ghi-chu.md' }),
      toolUse('read_file', { path: `../../${other.id}/index.html` }),
      toolUse('read_file', { path: 'index.html' }),
    ], [text('ok')]);
    await chat(t, p.id, 'spec', 'đọc đi');
    const res = t.ai.requests[1].messages.at(-1)!.content as any[];
    expect(res[0].content).toBe('files/ghi-chu.md\nui/index.html');
    expect(res[1].content).toBe('<h1 data-id="a">Gió Biển</h1>');
    expect(res[2].content).toBe('# Ghi chú\nMở cửa 6h');
    expect(res.slice(3).map((r) => r.isError)).toEqual([true, true]);
  });

  it('AC-48: removing a business file mid-chat posts "Đã bỏ <tên>" and it is not sent later', async () => {
    const { t, p } = await setup();
    t.ai.push([text('Chào')]);
    await chat(t, p.id, 'spec', 'bắt đầu');
    const [f] = (await upload(t, p.id, [{ name: 'bang-luong.csv', bytes: enc('Tên,Lương\nHà,9') }])).json;
    expect((await messages(t, p.id, 'spec')).at(-1)!.content.text).toBe('📎 Đã thêm bang-luong.csv');
    await call(t, 'DELETE', `/projects/${p.id}/files/${f.id}`);
    expect((await messages(t, p.id, 'spec')).at(-1)).toMatchObject({ role: 'system_event', content: { text: 'Đã bỏ bang-luong.csv' } });
    t.ai.push([toolUse('read_file', { path: 'files/bang-luong.csv' })], [text('ok')]);
    await chat(t, p.id, 'spec', 'tiếp');
    const sent = JSON.stringify(t.ai.requests[1].messages);
    expect(sent).not.toContain('Hà,9');
    expect(sent).toContain('Đã bỏ bang-luong.csv');
    expect((t.ai.requests[2].messages.at(-1)!.content as any[])[0].isError).toBe(true);
    expect(t.ai.requests[1].system).not.toContain('bang-luong.csv');
  });

  it('AC-06/AC-07/AC-19 on S-06: no key 424, 401 invalidates, busy retry', async () => {
    const t = await makeTestDeps();
    const p = await newProject(t, 'trien-khai');
    expect((await chat(t, p.id, 'spec', 'x')).status).toBe(424);
    await withKey(t);
    t.ai.push(new AiError('busy', 'rate_limit_error', 429));
    const busy = await chat(t, p.id, 'spec', 'x');
    expect(ofType(busy.events, 'error')[0].data.code).toBe('AI_BUSY');
    t.ai.push(new AiError('auth', 'bad key', 401));
    const auth = await retry(t, p.id, 'spec');
    expect(ofType(auth.events, 'error')[0].data.code).toBe('NO_VALID_KEY');
    expect((await call(t, 'GET', '/settings')).json.api_key_status).toBe('invalid');
    expect((await messages(t, p.id, 'spec')).map((m) => m.role)).toEqual(['user']);
  });
});
