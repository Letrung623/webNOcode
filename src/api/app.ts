// STUB — owned by the backend worker. Replace with the real Hono app.
import { Hono } from 'hono';
import type { Deps } from './ports';

export function createApp(_deps: Deps) {
  return new Hono().basePath('/api');
}
export async function seed(_deps: Deps): Promise<void> {}
