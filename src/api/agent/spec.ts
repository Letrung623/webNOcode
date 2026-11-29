// spec agent (BR-21, BR-22, BR-23): grill-ideas over read-only ui/ and files/.
import { uuidv7 } from 'uuidv7';
import { slugify, validateProjectName } from '../domain';
import { specDocuments } from '../db/schema';
import { classify, IMAGE_MEDIA } from '../convert';
import { fileExt } from '../http';
import { isTextPath } from '../mime';
import type { AiBlock } from '../ports';
import { activeFiles, isUiKind, markSent, readConverted, uiFiles } from '../services/files';
import { reloadProject, updateProject } from '../services/projects';
import { toBase64 } from './create-ui';
import { ToolError, listUnder, normalizeToolPath, str } from './paths';
import { specAddendum } from './prompts';
import { tool, type Session, type SessionFactory, type ToolOutcome } from './session';

const TOOLS = [
  tool('list_files', 'Liệt kê file đọc được: giao diện ở ui/, file nghiệp vụ ở files/.', {
    dir: { type: 'string', description: 'Ví dụ "ui", "ui/features" hoặc "files". Bỏ trống = tất cả.' },
  }),
  tool('read_file', 'Đọc một file (chỉ đọc) trong ui/ hoặc files/. File Excel/Word trả về bản đã chuyển sang chữ.', { path: { type: 'string' } }, ['path']),
  tool('write_spec', 'Giao bản đặc tả hoàn chỉnh (markdown). App lưu thành file ideas_<slug>.md để người dùng tải về.', { content: { type: 'string' } }, ['content']),
  tool('set_project_name', 'Đặt tên dự án theo tên doanh nghiệp người dùng nói ra.', { name: { type: 'string' } }, ['name']),
];

export const specFileName = (slug: string) => `ideas_${slug}.md`;

export const specSession: SessionFactory = async (deps, project, io): Promise<Session> => {
  let p = project;
  const active = await activeFiles(deps, p.id);
  const ui = active.find((f) => isUiKind(f.kind));
  const business = active.filter((f) => f.kind === 'business');
  const uiMap = await uiFiles(deps, ui);
  let spec: { id: string; file_name: string } | null = null;

  const view = new Map<string, () => Promise<string>>();
  for (const [k, bytes] of uiMap) {
    view.set(`ui/${k}`, async () => (isTextPath(k) ? new TextDecoder().decode(bytes) : `(file nhị phân, ${bytes.length} byte)`));
  }
  for (const f of business) {
    view.set(`files/${f.fileName}`, async () => {
      const text = await readConverted(deps, f);
      if (text != null) return text;
      return classify(f.fileName) === 'pdf' ? '(PDF đã gửi kèm ở lượt đầu sau khi thêm)' : '(ảnh đã gửi kèm ở lượt đầu sau khi thêm)';
    });
  }

  const unsent = active.filter((f) => f.sentToAiAt == null);
  const attachments: AiBlock[] = [];
  for (const f of unsent) {
    if (isUiKind(f.kind)) {
      attachments.push({ type: 'text', text: `[webNOcode] Giao diện ${f.fileName} đã được giải nén ở ui/ (đọc bằng list_files, read_file).` });
      continue;
    }
    const cls = classify(f.fileName);
    if (cls === 'image' || cls === 'pdf') {
      const bytes = await deps.files.get(f.path);
      if (!bytes) continue;
      attachments.push({ type: 'text', text: `[webNOcode] File nghiệp vụ ${f.fileName}:` });
      attachments.push(cls === 'image'
        ? { type: 'image', mediaType: IMAGE_MEDIA[fileExt(f.fileName)] ?? 'image/png', dataBase64: toBase64(bytes) }
        : { type: 'document', mediaType: 'application/pdf', dataBase64: toBase64(bytes) });
    } else {
      const text = (await readConverted(deps, f)) ?? '';
      attachments.push({ type: 'text', text: `[webNOcode] File nghiệp vụ ${f.fileName} (đọc lại ở files/${f.fileName}):\n${text}` });
    }
  }

  const exec = async (name: string, input: unknown): Promise<ToolOutcome> => {
    switch (name) {
      case 'list_files': {
        const dir = normalizeToolPath((input as { dir?: unknown })?.dir ?? '', { allowRoot: true });
        return { content: listUnder(view.keys(), dir).join('\n') || '(trống)' };
      }
      case 'read_file': {
        const path = normalizeToolPath((input as { path?: unknown })?.path);
        const read = view.get(path);
        if (!read) throw new ToolError(`Không có file ${path} (chỉ đọc được trong ui/ và files/)`);
        return { content: await read() };
      }
      case 'write_spec': {
        const content = str(input, 'content');
        if (!content.trim()) throw new ToolError('Đặc tả đang trống');
        const row = { id: uuidv7(), projectId: p.id, fileName: specFileName(p.slug), content, createdAt: deps.now() };
        await deps.db.insert(specDocuments).values(row);
        await updateProject(deps, p.id, { status: 'spec_ready' });
        spec = { id: row.id, file_name: row.fileName };
        await io.emit({ event: 'spec_ready', data: { spec_id: row.id, file_name: row.fileName } });
        return { content: `Đã lưu ${row.fileName}, người dùng tải về được rồi.` };
      }
      case 'set_project_name': {
        const nm = validateProjectName(str(input, 'name'));
        await updateProject(deps, p.id, { name: nm, slug: slugify(nm), nameIsCustom: true });
        p = await reloadProject(deps, p.id);
        return { content: `Đã đặt tên dự án: ${nm}` };
      }
    }
    throw new ToolError(`Không có tool ${name}`);
  };

  return {
    system: `${deps.assets.promptSpec}\n\n${specAddendum({
      uiFile: ui?.fileName ?? null, files: business.map((f) => f.fileName), specFileName: specFileName(p.slug),
    })}`,
    tools: TOOLS,
    webSearch: true,
    attachments,
    exec,
    afterModelDone: async () => null,
    async finish(complete) {
      if (complete) await markSent(deps, unsent.map((f) => f.id));
    },
    messageExtras: () => (spec ? { spec } : {}),
  };
};
