// create_ui agent (BR-14, BR-16): grill-ideas-fe over the project's site folder.
import { asc, isNull } from 'drizzle-orm';
import type { Feature } from '../../shared/contract';
import { checkSite, cloneFiles, parseFeatures, slugify, validateProjectName, writeText, type SiteFiles } from '../domain';
import { frameGroups, frames } from '../db/schema';
import { fileExt } from '../http';
import { IMAGE_MEDIA } from '../convert';
import { isTextPath } from '../mime';
import type { AiBlock, Deps } from '../ports';
import { reloadProject, updateProject, type ProjectRow } from '../services/projects';
import { currentSiteFiles, deleteDraft, featuresOf, readDraft, saveVersion, writeDraft } from '../services/site';
import { ToolError, listUnder, normalizeToolPath, str } from './paths';
import { createUiAddendum, type CatalogueFrame } from './prompts';
import { tool, type Session, type SessionFactory, type ToolOutcome } from './session';

export const MAX_FIX_ROUNDS = 3;
export const UNCLEAN_CHIP = 'Có vài chỗ chưa chuẩn, bạn cứ nhắn AI sửa';

const TOOLS = [
  tool('list_files', 'Liệt kê file trong folder giao diện của dự án (hoặc trong frames/<mã>/ của khung mẫu, chỉ đọc).', {
    dir: { type: 'string', description: 'Folder con, ví dụ "features" hoặc "frames/BH-01". Bỏ trống = gốc.' },
  }),
  tool('read_file', 'Đọc một file văn bản trong folder giao diện, hoặc trong frames/<mã>/ (chỉ đọc).', { path: { type: 'string' } }, ['path']),
  tool('write_file', 'Ghi (tạo hoặc ghi đè) một file văn bản trong folder giao diện.', { path: { type: 'string' }, content: { type: 'string' } }, ['path', 'content']),
  tool('delete_file', 'Xoá một file trong folder giao diện.', { path: { type: 'string' } }, ['path']),
  tool('check_site', 'Kiểm tra folder giao diện theo Phụ lục B (thay cho scripts/check.py). Trả về danh sách lỗi.'),
  tool('set_frame', 'Ghi lại khung mẫu đã chọn: mã khung trong danh mục, hoặc null nếu tự dựng khung.', {
    code: { type: ['string', 'null'], description: 'Ví dụ "BH-01", hoặc null' },
  }, ['code']),
  tool('set_project_name', 'Đặt tên dự án theo tên quán/doanh nghiệp người dùng nói ra.', { name: { type: 'string' } }, ['name']),
  tool('request_draw_approval', 'Xin người dùng duyệt trước khi vẽ: app hiện hai nút "Đồng ý, tạo đi" và "Khoan, mình muốn thêm".'),
];

interface FrameRef { id: string; code: string; folderPath: string }

async function loadCatalogue(deps: Deps) {
  const groups = await deps.db.select().from(frameGroups).orderBy(asc(frameGroups.sortOrder));
  const rows = await deps.db.select().from(frames).where(isNull(frames.deletedAt));
  const groupBySlug = new Map(groups.map((g) => [g.slug, g]));
  const catalogue: (CatalogueFrame & FrameRef)[] = rows
    .map((f) => ({
      id: f.id, code: f.code, folderPath: f.folderPath, name: f.name, description: f.description,
      groupName: groupBySlug.get(f.groupSlug as never)?.nameVi ?? f.groupSlug,
      skillFrameId: groupBySlug.get(f.groupSlug as never)?.skillFrameId ?? '',
    }))
    .sort((a, b) => a.code.localeCompare(b.code, 'en', { numeric: true }));
  const groupInfo = groups.map((g) => ({ name: g.nameVi, skillFrameId: g.skillFrameId, frameCount: rows.filter((f) => f.groupSlug === g.slug).length }));
  return { catalogue, groupInfo };
}

const logoSitePath = (p: ProjectRow) => (p.logoPath ? `assets/logo.${fileExt(p.logoPath)}` : null);

export async function logoBlocks(deps: Deps, p: ProjectRow): Promise<AiBlock[]> {
  if (!p.logoPath) return [];
  const bytes = await deps.files.get(p.logoPath);
  if (!bytes) return [];
  const ext = fileExt(p.logoPath);
  const intro: AiBlock = { type: 'text', text: `Logo của dự án (đã lưu ở ${logoSitePath(p)}):` };
  if (ext === 'svg') return [intro, { type: 'text', text: new TextDecoder().decode(bytes) }];
  return [intro, { type: 'image', mediaType: IMAGE_MEDIA[ext] ?? 'image/png', dataBase64: toBase64(bytes) }];
}

export function toBase64(bytes: Uint8Array) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

const sameFiles = (a: SiteFiles, b: SiteFiles) =>
  a.size === b.size && [...a].every(([k, v]) => { const o = b.get(k); return !!o && o.length === v.length && o.every((x, i) => x === v[i]); });

const featureLine = (fs: Feature[]) => [...fs].sort((a, b) => a.thu_tu - b.thu_tu).map((f) => `${f.thu_tu}. ${f.ten}`).join(' · ');

export const createUiSession: SessionFactory = async (deps, project, io): Promise<Session> => {
  let p = project;
  const { catalogue, groupInfo } = await loadCatalogue(deps);
  const drawnAtStart = p.currentSiteVersionId != null;
  const initial = (await currentSiteFiles(deps, p)) ?? (await readDraft(deps, p.id)) ?? new Map<string, Uint8Array>();
  const work = cloneFiles(initial);
  if (!drawnAtStart) {
    if (!work.has('base.css')) writeText(work, 'base.css', deps.assets.siteBaseCss);
    if (!work.has('hanh-vi.js')) writeText(work, 'hanh-vi.js', deps.assets.siteHanhViJs);
    const logoPath = logoSitePath(p);
    if (logoPath && p.logoPath && !work.has(logoPath)) {
      const bytes = await deps.files.get(p.logoPath);
      if (bytes) work.set(logoPath, bytes);
    }
  }
  const baseline = cloneFiles(work);
  const featuresBefore = featuresOf(initial);
  const chosen = p.frameId ? catalogue.find((f) => f.id === p.frameId) ?? null : null;
  let approval = false;
  let unclean = false;
  let fixRounds = 0;

  const changed = () => !sameFiles(baseline, work);
  const pendingDraw = () => p.currentSiteVersionId == null && work.has('index.html');

  const frameFile = async (path: string): Promise<{ ref: FrameRef; rel: string } | null> => {
    const [, code, ...rest] = path.split('/');
    const ref = catalogue.find((f) => f.code === code);
    if (!ref) throw new ToolError(`Không có khung ${code} trong kho`);
    return { ref, rel: rest.join('/') };
  };

  const exec = async (name: string, input: unknown): Promise<ToolOutcome> => {
    switch (name) {
      case 'list_files': {
        const dir = normalizeToolPath((input as { dir?: unknown })?.dir ?? '', { allowRoot: true });
        if (dir === 'frames' || dir.startsWith('frames/')) {
          if (dir === 'frames') return { content: catalogue.map((f) => `frames/${f.code}/`).join('\n') || '(kho khung trống)' };
          const { ref, rel } = (await frameFile(dir))!;
          const keys = await deps.files.list(ref.folderPath);
          const paths = listUnder(keys.map((k) => k.slice(ref.folderPath.length)), rel).map((k) => `frames/${ref.code}/${k}`);
          return { content: paths.join('\n') || '(trống)' };
        }
        const paths = listUnder(work.keys(), dir).map((k) => `${k} (${work.get(k)!.length} byte)`);
        if (!dir && chosen) paths.push(`frames/${chosen.code}/ (khung đã chọn, chỉ đọc)`);
        return { content: paths.join('\n') || '(trống)' };
      }
      case 'read_file': {
        const path = normalizeToolPath((input as { path?: unknown })?.path);
        let bytes: Uint8Array | null | undefined;
        if (path.startsWith('frames/')) {
          const { ref, rel } = (await frameFile(path))!;
          bytes = await deps.files.get(`${ref.folderPath}${rel}`);
        } else bytes = work.get(path);
        if (!bytes) throw new ToolError(`Không có file ${path}`);
        if (!isTextPath(path)) return { content: `(file nhị phân, ${bytes.length} byte)` };
        return { content: new TextDecoder().decode(bytes) };
      }
      case 'write_file': {
        const path = normalizeToolPath((input as { path?: unknown })?.path);
        if (path.startsWith('frames/')) throw new ToolError('frames/ chỉ đọc, hãy ghi vào folder giao diện');
        const content = str(input, 'content');
        if (path === 'features.json') parseFeatures(content);
        writeText(work, path, content);
        return { content: `Đã ghi ${path}` };
      }
      case 'delete_file': {
        const path = normalizeToolPath((input as { path?: unknown })?.path);
        if (!work.delete(path)) throw new ToolError(`Không có file ${path}`);
        return { content: `Đã xoá ${path}` };
      }
      case 'check_site': {
        const errors = checkSite(work, deps.assets.siteHanhViJs);
        return { content: errors.length ? errors.join('\n') : 'Không có lỗi' };
      }
      case 'set_frame': {
        if (p.currentSiteVersionId != null) throw new ToolError('Giao diện đã vẽ, không đổi khung được nữa');
        const code = (input as { code?: unknown })?.code;
        if (code == null || code === '') {
          await updateProject(deps, p.id, { frameId: null, frameCodeSnapshot: null, frameChosenByAi: true });
        } else {
          const ref = catalogue.find((f) => f.code === code);
          if (!ref) throw new ToolError(`Không có khung ${String(code)} trong kho`);
          await updateProject(deps, p.id, { frameId: ref.id, frameCodeSnapshot: ref.code, frameChosenByAi: ref.id !== project.frameId || project.frameChosenByAi });
        }
        p = await reloadProject(deps, p.id);
        return { content: 'Đã ghi lựa chọn khung' };
      }
      case 'set_project_name': {
        const nm = validateProjectName(str(input, 'name'));
        await updateProject(deps, p.id, { name: nm, slug: slugify(nm), nameIsCustom: true });
        p = await reloadProject(deps, p.id);
        return { content: `Đã đặt tên dự án: ${nm}` };
      }
      case 'request_draw_approval': {
        approval = true;
        await io.emit({ event: 'approval_requested', data: {} });
        return { content: 'Đã hiện hai nút duyệt. Kết thúc lượt và chờ người dùng trả lời.' };
      }
    }
    throw new ToolError(`Không có tool ${name}`);
  };

  return {
    system: `${deps.assets.promptCreateUi}\n\n${createUiAddendum({
      chosen, catalogue, groups: groupInfo, logoFile: logoSitePath(p), drawn: drawnAtStart,
    })}`,
    tools: TOOLS,
    webSearch: false,
    attachments: p.logoPending ? await logoBlocks(deps, p) : [],
    exec,

    async afterModelDone() {
      if (!pendingDraw() && !(drawnAtStart && changed())) return null;
      const errors = checkSite(work, deps.assets.siteHanhViJs);
      if (!errors.length) { unclean = false; return null; }
      if (fixRounds >= MAX_FIX_ROUNDS) { unclean = true; return null; }
      fixRounds++;
      return `[webNOcode] check_site còn ${errors.length} lỗi, sửa hết rồi chạy lại check_site:\n- ${errors.join('\n- ')}`;
    },

    async finish(complete) {
      p = await reloadProject(deps, p.id);
      const featuresAfter = featuresOf(work);
      if (JSON.stringify(featuresAfter) !== JSON.stringify(featuresBefore)) {
        await io.emit({ event: 'features_updated', data: { features: featuresAfter } });
        const before = new Map(featuresBefore.map((f) => [f.id, f]));
        const fresh = featuresAfter.filter((f) => { const o = before.get(f.id); return !o || o.ten !== f.ten || o.trang_thai !== f.trang_thai; });
        if (fresh.length) await io.chip({ text: `✅ Đã thêm chức năng: ${featureLine(fresh)}` });
      }
      if (p.currentSiteVersionId == null) {
        if (complete && work.has('index.html')) {
          const v = await saveVersion(deps, p.id, work, 'ai_draw');
          await deleteDraft(deps, p.id);
          const status = p.status === 'draft' || p.status === 'interviewing_ui' ? 'drawn' : p.status;
          await updateProject(deps, p.id, { status, lastScreen: 'ban-lam-viec' });
          await io.emit({ event: 'site_updated', data: { version_seq: v.seq, cause: 'ai_draw', drawn: true } });
          if (unclean) await io.chip({ text: UNCLEAN_CHIP });
        } else if (changed()) {
          await writeDraft(deps, p.id, work);
        }
      } else if (changed()) {
        const v = await saveVersion(deps, p.id, work, 'ai_edit_global');
        await io.emit({ event: 'site_updated', data: { version_seq: v.seq, cause: 'ai_edit_global', drawn: false } });
        if (complete && unclean) await io.chip({ text: UNCLEAN_CHIP });
      }
      if (complete && p.logoPending) await updateProject(deps, p.id, { logoPending: false });
    },

    messageExtras: () => (approval ? { approval_requested: true } : {}),
  };
};
