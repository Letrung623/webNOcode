import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import type { SettingsDto } from '../../shared/contract';
import { appSettings } from '../db/schema';
import { ApiError, authorize, jsonBody, validation } from '../http';
import type { Deps } from '../ports';
import { getSettings } from '../services/settings';

const dto = (s: Awaited<ReturnType<typeof getSettings>>): SettingsDto => ({
  api_key_status: s?.apiKeyStatus ?? 'none', last4: s?.apiKeyLast4 ?? null,
});

const REJECTED = 'Key không dùng được';

export function settingsRoutes(deps: Deps) {
  const r = new Hono();

  r.get('/settings', async (c) => {
    authorize('settings.manage', { kind: 'app' });
    return c.json(dto(await getSettings(deps)));
  });

  r.put('/settings/api-key', async (c) => {
    authorize('settings.manage', { kind: 'app' });
    const body = await jsonBody<{ key?: unknown }>(c);
    const key = typeof body.key === 'string' ? body.key.trim() : '';
    if (!key) throw validation('Bạn chưa dán key');
    const current = await getSettings(deps);
    // BR-01: only Anthropic keys; an OpenAI-style key never reaches the provider.
    const verdict = key.startsWith('sk-ant-') ? await deps.ai.validateKey(key) : 'rejected';
    if (verdict === 'unreachable') {
      throw new ApiError(503, 'PROVIDER_UNREACHABLE', 'Không kiểm tra được key, kiểm tra mạng rồi thử lại');
    }
    if (verdict === 'rejected') {
      // BR-02: a previously valid key stays stored and usable.
      if (current?.apiKeyStatus !== 'valid') {
        await deps.db.update(appSettings).set({ apiKeyStatus: 'invalid', apiKeyCheckedAt: deps.now() }).where(eq(appSettings.id, 1));
      }
      throw new ApiError(422, 'KEY_REJECTED', REJECTED);
    }
    await deps.db.update(appSettings).set({
      apiKey: await deps.secrets.encrypt(key), apiKeyLast4: key.slice(-4), apiKeyStatus: 'valid', apiKeyCheckedAt: deps.now(),
    }).where(eq(appSettings.id, 1));
    return c.json(dto(await getSettings(deps)));
  });

  r.delete('/settings/api-key', async (c) => {
    authorize('settings.manage', { kind: 'app' });
    await deps.db.update(appSettings).set({ apiKey: null, apiKeyLast4: null, apiKeyStatus: 'none', apiKeyCheckedAt: null }).where(eq(appSettings.id, 1));
    return c.body(null, 204);
  });

  return r;
}
