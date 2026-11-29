import { Hono, type Context } from 'hono';
import { streamSSE } from 'hono/streaming';
import type { ConversationDto, ConversationKind, MessageContent, SseEvent } from '../../shared/contract';
import { runTurn } from '../agent/runtime';
import { ApiError, jsonBody, notFound, validation } from '../http';
import type { Deps } from '../ports';
import {
  appendMessage, deleteMessagesAfter, ensureConversation, findConversation, listMessages, toMessageDto, type MessageRow,
} from '../services/conversations';
import { activeFiles } from '../services/files';
import { loadProject, updateProject, type ProjectRow } from '../services/projects';
import { requireAiKey } from '../services/settings';

const KINDS: ConversationKind[] = ['create_ui', 'spec'];

function kindOf(c: Context): ConversationKind {
  const k = c.req.param('kind') as ConversationKind;
  if (!KINDS.includes(k)) throw notFound('Không có cuộc trò chuyện này');
  return k;
}

function stream(c: Context, deps: Deps, pid: string, kind: ConversationKind, key: { apiKey: string; model: string }, first: MessageRow[] = []) {
  return streamSSE(c, async (s) => {
    const emit = async (e: SseEvent) => { await s.writeSSE({ event: e.event, data: JSON.stringify(e.data) }); };
    for (const m of first) await emit({ event: 'system_event', data: { message: toMessageDto(m) } });
    await runTurn(deps, { projectId: pid, kind, key, emit });
  });
}

/** §5 status transitions on a user message. */
async function onUserMessage(deps: Deps, p: ProjectRow, kind: ConversationKind) {
  if (kind === 'create_ui' && p.status === 'draft') await updateProject(deps, p.id, { status: 'interviewing_ui' });
  if (kind === 'spec' && p.status !== 'spec_interview') await updateProject(deps, p.id, { status: 'spec_interview' });
}

export function conversationRoutes(deps: Deps) {
  const r = new Hono();

  r.get('/projects/:id/conversations/:kind', async (c) => {
    const p = await loadProject(deps, c.req.param('id'));
    const kind = kindOf(c);
    const conv = await findConversation(deps, p.id, kind);
    const messages = conv ? (await listMessages(deps, conv.id)).map(toMessageDto) : [];
    return c.json({ kind, messages } satisfies ConversationDto);
  });

  r.post('/projects/:id/conversations/:kind/messages', async (c) => {
    const p = await loadProject(deps, c.req.param('id'), 'project.update');
    const kind = kindOf(c);
    const body = await jsonBody<{ text?: unknown }>(c);
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    if (!text) throw validation('Bạn chưa nhập tin nhắn');
    const key = await requireAiKey(deps);

    const conv = await ensureConversation(deps, p.id, kind);
    const firstUserTurn = !(await listMessages(deps, conv.id)).some((m) => m.role === 'user');
    const content: MessageContent = { text };
    const attachments: NonNullable<MessageContent['attachments']> = [];
    let files: Awaited<ReturnType<typeof activeFiles>> = [];
    if (kind === 'create_ui' && p.logoPending && p.logoPath) attachments.push({ kind: 'image', name: p.logoPath.split('/').pop()! });
    if (kind === 'spec') {
      files = await activeFiles(deps, p.id);
      for (const f of files.filter((f) => !f.sentToAiAt)) attachments.push({ kind: 'file', name: f.fileName });
    }
    if (attachments.length) content.attachments = attachments;
    // UC-19: the first spec turn opens with a system event listing the attached files.
    const opening: MessageRow[] = [];
    if (kind === 'spec' && firstUserTurn && files.length) {
      opening.push(await appendMessage(deps, p.id, conv.id, 'system_event', {
        text: `📎 Đã gửi cho AI ${files.length} file: ${files.map((f) => f.fileName).join(', ')}`,
      }));
    }
    await appendMessage(deps, p.id, conv.id, 'user', content);
    await onUserMessage(deps, p, kind);

    return stream(c, deps, p.id, kind, key, opening);
  });

  r.post('/projects/:id/conversations/:kind/retry', async (c) => {
    const p = await loadProject(deps, c.req.param('id'), 'project.update');
    const kind = kindOf(c);
    const conv = await findConversation(deps, p.id, kind);
    const lastUser = conv ? (await listMessages(deps, conv.id)).filter((m) => m.role === 'user').pop() : undefined;
    if (!conv || !lastUser) throw new ApiError(409, 'CONFLICT', 'Chưa có tin nhắn nào để thử lại');
    const key = await requireAiKey(deps);
    // Re-run the same turn: drop everything after the last user message (partial reply, busy chip).
    await deleteMessagesAfter(deps, conv.id, lastUser.seq);
    return stream(c, deps, p.id, kind, key);
  });

  return r;
}
