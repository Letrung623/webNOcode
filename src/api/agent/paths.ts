// Agent tool paths are relative to a sandbox root; anything absolute or climbing out is rejected (AC-20).

export class ToolError extends Error {}

export function normalizeToolPath(raw: unknown, { allowRoot = false } = {}): string {
  if (typeof raw !== 'string') throw new ToolError('Thiếu đường dẫn');
  let p = raw.trim();
  if (p.includes('\\')) throw new ToolError(`Đường dẫn không hợp lệ: ${raw} (dùng dấu /)`);
  if (p.startsWith('/') || /^[a-zA-Z]:/.test(p) || p.startsWith('~')) throw new ToolError(`Không được dùng đường dẫn tuyệt đối: ${raw}`);
  while (p.startsWith('./')) p = p.slice(2);
  p = p.replace(/\/+$/, '');
  const segs = p.split('/');
  if (segs.some((s) => s === '..')) throw new ToolError(`Không được ra ngoài folder dự án: ${raw}`);
  if (segs.some((s) => s === '' || s === '.') && p !== '') throw new ToolError(`Đường dẫn không hợp lệ: ${raw}`);
  if (!p && !allowRoot) throw new ToolError('Thiếu đường dẫn');
  return p;
}

export function listUnder(paths: Iterable<string>, dir: string): string[] {
  const prefix = dir ? `${dir}/` : '';
  return [...paths].filter((p) => p.startsWith(prefix)).sort();
}

export const str = (input: unknown, key: string): string => {
  const v = (input as Record<string, unknown> | null)?.[key];
  if (typeof v !== 'string') throw new ToolError(`Thiếu tham số ${key}`);
  return v;
};
