import { describe, expect, it } from 'vitest';
import { businessFiles } from '../../src/api/db/schema';
import { docxToMarkdown } from '../../src/api/convert';
import { makeTestDeps, type TestDeps } from '../helpers/deps';
import { call, enc, form, newProject, zipOf } from '../helpers/api';
import { docxBytes, xlsxBytes } from '../helpers/office';

const upload = (t: TestDeps, pid: string, files: { name: string; bytes: Uint8Array }[], kind = 'business') =>
  call(t, 'POST', `/projects/${pid}/files`, form({ kind }, files));

const convertedText = async (t: TestDeps, fileId: string) => {
  const rows = await t.db.select().from(businessFiles);
  const row = rows.find((r) => r.id === fileId)!;
  return new TextDecoder().decode((await t.files.get(row.convertedPath!))!);
};

describe('business files (A-29..A-32)', () => {
  it('AC-37: a 30 MB xlsx → 413 naming the file', async () => {
    const t = await makeTestDeps();
    const p = await newProject(t, 'trien-khai');
    const r = await upload(t, p.id, [{ name: 'so-ban-hang.xlsx', bytes: new Uint8Array(30 * 1024 * 1024) }]);
    expect(r.status).toBe(413);
    expect(r.json.error.code).toBe('TOO_LARGE');
    expect(r.json.error.message_vi).toContain('so-ban-hang.xlsx');
  });

  it('AC-37: the 21st business file → 409 TOO_MANY_FILES', async () => {
    const t = await makeTestDeps();
    const p = await newProject(t, 'trien-khai');
    const twenty = Array.from({ length: 20 }, (_, i) => ({ name: `ghi-chu-${i}.txt`, bytes: enc(`ghi chú ${i}`) }));
    expect((await upload(t, p.id, twenty)).status).toBe(201);
    const r = await upload(t, p.id, [{ name: 'them.txt', bytes: enc('x') }]);
    expect(r.status).toBe(409);
    expect(r.json.error.code).toBe('TOO_MANY_FILES');
    // A UI zip does not count as a business file.
    expect((await upload(t, p.id, [{ name: 'giao-dien.zip', bytes: zipOf({ 'index.html': '<p></p>' }) }], 'ui_zip')).status).toBe(201);
  });

  it('AC-37: an .exe → 415', async () => {
    const t = await makeTestDeps();
    const p = await newProject(t, 'trien-khai');
    const r = await upload(t, p.id, [{ name: 'setup.exe', bytes: enc('MZ') }]);
    expect(r.status).toBe(415);
    expect(r.json.error.message_vi).toContain('setup.exe');
    expect((await call(t, 'GET', `/projects/${p.id}/files`)).json).toEqual([]);
  });

  it('AC-47: a 2-sheet xlsx → 2 cached CSV texts; a 3,000-row sheet is cut to 2,000 with a note', async () => {
    const t = await makeTestDeps();
    const p = await newProject(t, 'trien-khai');
    const big = [['STT', 'Món'], ...Array.from({ length: 2999 }, (_, i) => [i + 1, `Món ${i + 1}`])];
    const r = await upload(t, p.id, [{ name: 'menu.xlsx', bytes: xlsxBytes({ 'Đồ uống': [['Tên', 'Giá'], ['Bạc xỉu', 32000]], 'Lịch sử': big }) }]);
    expect(r.status).toBe(201);
    const txt = await convertedText(t, r.json[0].id);
    const sections = txt.split('## Sheet: ').slice(1);
    expect(sections).toHaveLength(2);
    expect(sections[0]).toContain('Đồ uống\n```csv\nTên,Giá\nBạc xỉu,32000\n```');
    const csvLines = sections[1].split('```csv\n')[1].split('\n```')[0].split('\n');
    expect(csvLines).toHaveLength(2000);
    expect(sections[1]).toContain('chỉ giữ 2000 dòng đầu trên tổng 3000 dòng');
  });

  it('BR-23: csv is converted per sheet; docx becomes markdown text', async () => {
    const t = await makeTestDeps();
    const p = await newProject(t, 'trien-khai');
    const r = await upload(t, p.id, [
      { name: 'khach.csv', bytes: enc('Tên,SĐT\nHà,0905\n') },
      { name: 'quy-trinh.docx', bytes: docxBytes('<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Quy trình</w:t></w:r></w:p><w:p><w:r><w:t>Khách </w:t></w:r><w:r><w:t>gọi món</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>A</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>B</w:t></w:r></w:p></w:tc></w:tr></w:tbl>') },
      { name: 'anh.png', bytes: new Uint8Array([137, 80]) },
    ]);
    expect(r.status).toBe(201);
    expect(await convertedText(t, r.json[0].id)).toContain('Tên,SĐT\nHà,0905');
    expect(await convertedText(t, r.json[1].id)).toBe('# Quy trình\n\nKhách gọi món\n\n| A | B |\n| --- | --- |');
    const rows = await t.db.select().from(businessFiles);
    expect(rows.find((x) => x.fileName === 'anh.png')!.convertedPath).toBeNull();
    expect(docxToMarkdown(zipOf({ 'x.txt': 'no doc' }))).toBe('');
  });

  it('UC-18: first UI zip names the project and moves it to spec_interview; a new UI zip replaces the previous one', async () => {
    const t = await makeTestDeps();
    const p = await newProject(t, 'trien-khai');
    await upload(t, p.id, [{ name: 'Quán Gió Biển.zip', bytes: zipOf({ 'index.html': 'a' }) }], 'ui_zip');
    expect((await call(t, 'GET', `/projects/${p.id}`)).json).toMatchObject({ status: 'spec_interview', name: 'Quán Gió Biển', slug: 'quan-gio-bien' });
    await upload(t, p.id, [{ name: 'moi.zip', bytes: zipOf({ 'index.html': 'b' }) }], 'ui_folder');
    const listed = (await call(t, 'GET', `/projects/${p.id}/files`)).json;
    expect(listed.map((f: any) => f.file_name)).toEqual(['moi.zip']);
    expect((await call(t, 'GET', `/projects/${p.id}`)).json.name).toBe('Quán Gió Biển');
    expect((await upload(t, p.id, [{ name: 'x.rar', bytes: enc('x') }], 'ui_zip')).status).toBe(415);
  });

  it('A-32: removing a file hides it from the list', async () => {
    const t = await makeTestDeps();
    const p = await newProject(t, 'trien-khai');
    const [f] = (await upload(t, p.id, [{ name: 'a.md', bytes: enc('# a') }])).json;
    expect((await call(t, 'DELETE', `/projects/${p.id}/files/${f.id}`)).status).toBe(204);
    expect((await call(t, 'GET', `/projects/${p.id}/files`)).json).toEqual([]);
    expect((await call(t, 'DELETE', `/projects/${p.id}/files/${f.id}`)).status).toBe(404);
  });

  it('AC-46 (files): files of project A never show under project B', async () => {
    const t = await makeTestDeps();
    const a = await newProject(t, 'trien-khai');
    const b = await newProject(t, 'trien-khai');
    const [f] = (await upload(t, a.id, [{ name: 'a.txt', bytes: enc('a') }])).json;
    expect((await call(t, 'GET', `/projects/${b.id}/files`)).json).toEqual([]);
    expect((await call(t, 'DELETE', `/projects/${b.id}/files/${f.id}`)).status).toBe(404);
    expect((await call(t, 'GET', `/projects/${a.id}/files`)).json).toHaveLength(1);
  });
});
