// The webNOcode API: one Hono app mounted at /api, talking to the world only through Deps.
import { Hono } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type { ApiErrorBody, ErrorCode, GroupSlug } from '../shared/contract';
import { appSettings, frameGroups } from './db/schema';
import { DomainError } from './domain';
import { ApiError } from './http';
import type { Deps } from './ports';
import { conversationRoutes } from './routes/conversations';
import { fileRoutes } from './routes/files';
import { frameRoutes } from './routes/frames';
import { partRoutes } from './routes/parts';
import { projectRoutes } from './routes/projects';
import { settingsRoutes } from './routes/settings';
import { siteRoutes } from './routes/site';

const DOMAIN_STATUS: Partial<Record<string, ContentfulStatusCode>> = {
  CONFLICT: 409, NOTHING_TO_UNDO: 409, FRAME_LOCKED: 409, TOO_MANY_FILES: 409,
  TOO_LARGE: 413, UNSUPPORTED_TYPE: 415, NOT_FOUND: 400,
};

const errorJson = (code: ErrorCode, message_vi: string): ApiErrorBody => ({ error: { code, message_vi } });

export function createApp(deps: Deps) {
  const app = new Hono().basePath('/api');

  app.onError((err, c) => {
    if (err instanceof ApiError) return c.json(errorJson(err.code, err.messageVi), err.status as ContentfulStatusCode);
    if (err instanceof DomainError) {
      // Domain rules only see site files: a missing block id is an invalid request (A-19 → 400).
      const code = (err.code === 'OUT_OF_SCOPE' || err.code === 'NOT_FOUND' ? 'VALIDATION' : err.code) as ErrorCode;
      return c.json(errorJson(code, err.message_vi), DOMAIN_STATUS[err.code] ?? 400);
    }
    console.error('unhandled API error', err);
    return c.json(errorJson('CONFLICT', 'Có lỗi xảy ra, bạn thử lại nhé'), 500);
  });
  app.notFound((c) => c.json(errorJson('NOT_FOUND', 'Không tìm thấy'), 404));

  app.route('/', settingsRoutes(deps));
  app.route('/', frameRoutes(deps));
  app.route('/', projectRoutes(deps));
  app.route('/', siteRoutes(deps));
  app.route('/', partRoutes(deps));
  app.route('/', fileRoutes(deps));
  app.route('/', conversationRoutes(deps));
  return app;
}

/** Spec §4 FrameGroup seed: skill_frame_id maps to grill-ideas-fe Phụ lục A. */
export const FRAME_GROUPS: { slug: GroupSlug; codePrefix: string; nameVi: string; skillFrameId: string; icon: string; sortOrder: number }[] = [
  { slug: 'ban-hang', codePrefix: 'BH', nameVi: 'Bán hàng', skillFrameId: 'ban-hang', icon: '🛒', sortOrder: 1 },
  { slug: 'quan-ly', codePrefix: 'QL', nameVi: 'Quản lý', skillFrameId: 'quan-ly', icon: '📊', sortOrder: 2 },
  { slug: 'ca-nhan', codePrefix: 'CN', nameVi: 'Cá nhân', skillFrameId: 'gioi-thieu', icon: '🙂', sortOrder: 3 },
  { slug: 'dat-lich', codePrefix: 'DL', nameVi: 'Đặt lịch', skillFrameId: 'dat-lich', icon: '📅', sortOrder: 4 },
  { slug: 'landing', codePrefix: 'LP', nameVi: 'Landing page', skillFrameId: 'gioi-thieu', icon: '📣', sortOrder: 5 },
];

/** Idempotent first-start seed (AC-40). Built-in parts and prompts ship in deps.assets. */
export async function seed(deps: Deps): Promise<void> {
  await deps.db.insert(frameGroups).values(FRAME_GROUPS).onConflictDoNothing();
  await deps.db.insert(appSettings).values({ id: 1, apiKeyStatus: 'none' }).onConflictDoNothing();
}
