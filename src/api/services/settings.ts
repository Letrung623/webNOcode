import { eq } from 'drizzle-orm';
import { appSettings } from '../db/schema';
import { ApiError } from '../http';
import type { Deps } from '../ports';

export const NO_KEY_MESSAGE = 'Bạn cần nhập key AI dùng được trước đã';

export async function getSettings(deps: Deps) {
  const [row] = await deps.db.select().from(appSettings).where(eq(appSettings.id, 1));
  return row;
}

/** Usable key for an AI action (BR-04), else 424 NO_VALID_KEY before any provider call. */
export async function requireAiKey(deps: Deps): Promise<{ apiKey: string; model: string }> {
  const s = await getSettings(deps);
  if (!s || s.apiKeyStatus !== 'valid' || !s.apiKey) throw new ApiError(424, 'NO_VALID_KEY', NO_KEY_MESSAGE);
  return { apiKey: await deps.secrets.decrypt(s.apiKey), model: s.aiModel };
}

/** BR-04: an auth error from the provider flips the stored key to invalid. */
export async function markKeyInvalid(deps: Deps) {
  await deps.db.update(appSettings).set({ apiKeyStatus: 'invalid', apiKeyCheckedAt: deps.now() }).where(eq(appSettings.id, 1));
}
