import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { appSettings } from '../../src/api/db/schema';
import { text } from '../../src/api/ai/fake';
import { makeTestDeps } from '../helpers/deps';
import { call, chat, newProject, VALID_KEY, withKey } from '../helpers/api';

const stored = async (t: Awaited<ReturnType<typeof makeTestDeps>>) => (await t.db.select().from(appSettings).where(eq(appSettings.id, 1)))[0];

describe('settings (A-01..A-03)', () => {
  it('AC-01: a provider-accepted key becomes valid; A-01 exposes only status and last4', async () => {
    const t = await makeTestDeps();
    const put = await call(t, 'PUT', '/settings/api-key', { key: `  ${VALID_KEY}  ` });
    expect(put.status).toBe(200);
    expect(put.json).toEqual({ api_key_status: 'valid', last4: 'wxyz' });
    const get = await call(t, 'GET', '/settings');
    expect(get.json).toEqual({ api_key_status: 'valid', last4: 'wxyz' });
    expect(JSON.stringify(get.json)).not.toContain(VALID_KEY);
    expect(t.ai.validated).toEqual([VALID_KEY]);
  });

  it('AC-01: the key is stored as AES-GCM ciphertext, not plaintext', async () => {
    const t = await makeTestDeps();
    await withKey(t);
    const row = await stored(t);
    expect(row.apiKey).not.toContain(VALID_KEY);
    expect(row.apiKey).toMatch(/^v1:/);
    expect(await t.deps.secrets.decrypt(row.apiKey!)).toBe(VALID_KEY);
  });

  it('AC-02: a rejected key keeps the stored valid key and AI still works', async () => {
    const t = await makeTestDeps();
    await withKey(t);
    t.ai.validateResult = 'rejected';
    const put = await call(t, 'PUT', '/settings/api-key', { key: 'sk-ant-api03-other-key-abcd' });
    expect(put.status).toBe(422);
    expect(put.json.error).toEqual({ code: 'KEY_REJECTED', message_vi: 'Key không dùng được' });
    expect((await call(t, 'GET', '/settings')).json).toEqual({ api_key_status: 'valid', last4: 'wxyz' });
    expect(await t.deps.secrets.decrypt((await stored(t)).apiKey!)).toBe(VALID_KEY);

    const p = await newProject(t);
    t.ai.push([text('Chào bạn')]);
    const r = await chat(t, p.id, 'create_ui', 'xin chào');
    expect(r.status).toBe(200);
    expect(t.ai.requests[0].apiKey).toBe(VALID_KEY);
  });

  it('AC-02: a rejected first key shows status invalid', async () => {
    const t = await makeTestDeps();
    t.ai.validateResult = 'rejected';
    expect((await call(t, 'PUT', '/settings/api-key', { key: 'sk-ant-bad-1234' })).status).toBe(422);
    expect((await call(t, 'GET', '/settings')).json.api_key_status).toBe('invalid');
  });

  it('AC-03: an empty key never reaches the provider', async () => {
    const t = await makeTestDeps();
    const r = await call(t, 'PUT', '/settings/api-key', { key: '   ' });
    expect(r.status).toBe(400);
    expect(r.json.error.message_vi).toBe('Bạn chưa dán key');
    expect(t.ai.validated).toEqual([]);
  });

  it('AC-04: provider unreachable changes nothing', async () => {
    const t = await makeTestDeps();
    await withKey(t);
    const before = await stored(t);
    t.ai.validateResult = 'unreachable';
    const r = await call(t, 'PUT', '/settings/api-key', { key: 'sk-ant-api03-new-key-9999' });
    expect(r.status).toBe(503);
    expect(r.json.error).toEqual({ code: 'PROVIDER_UNREACHABLE', message_vi: 'Không kiểm tra được key, kiểm tra mạng rồi thử lại' });
    expect(await stored(t)).toEqual(before);
  });

  it('AC-50: an OpenAI-format key is "Key không dùng được" and the stored valid key is unchanged', async () => {
    const t = await makeTestDeps();
    await withKey(t);
    const r = await call(t, 'PUT', '/settings/api-key', { key: 'sk-proj-abcdefghijklmnop' });
    expect(r.status).toBe(422);
    expect(r.json.error.message_vi).toBe('Key không dùng được');
    expect((await call(t, 'GET', '/settings')).json).toEqual({ api_key_status: 'valid', last4: 'wxyz' });
  });

  it('A-03: removing the key sets status none and clears last4', async () => {
    const t = await makeTestDeps();
    await withKey(t);
    expect((await call(t, 'DELETE', '/settings/api-key')).status).toBe(204);
    expect((await call(t, 'GET', '/settings')).json).toEqual({ api_key_status: 'none', last4: null });
    expect((await stored(t)).apiKey).toBeNull();
  });
});
