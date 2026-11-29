// One user turn = a loop of provider steps that executes tool_use blocks until the model ends its turn.
import type { ConversationKind, MessageContent, SseEvent } from '../../shared/contract';
import { DomainError } from '../domain';
import { BUSY_MESSAGE } from '../ai/local';
import { AiError, type AiBlock, type AiMessage, type Deps } from '../ports';
import { appendMessage, ensureConversation, listMessages, toMessageDto, type MessageRow } from '../services/conversations';
import { projectDtoById, reloadProject } from '../services/projects';
import { markKeyInvalid, NO_KEY_MESSAGE } from '../services/settings';
import { createUiSession } from './create-ui';
import { ToolError } from './paths';
import type { Session, SessionFactory, TurnIo } from './session';
import { specSession } from './spec';

export const MAX_TOOL_CALLS = 40;
export const TOOL_LIMIT_CHIP = "AI cần thêm lượt, bạn nhắn 'tiếp' nhé";
const MAX_TOKENS = 32000;

const SESSIONS: Record<ConversationKind, SessionFactory> = { create_ui: createUiSession, spec: specSession };

/** Persisted user/assistant texts replayed as plain turns; tool traces are not replayed. */
export function historyToAi(rows: MessageRow[]): AiMessage[] {
  const out: AiMessage[] = [];
  for (const r of rows) {
    const text = r.content.text ?? '';
    if (!text.trim()) continue;
    const role = r.role === 'assistant' ? 'assistant' : 'user';
    const body = r.role === 'system_event' ? `[Thông báo của webNOcode] ${text}` : text;
    const last = out[out.length - 1];
    if (last && last.role === role) last.content.push({ type: 'text', text: body });
    else out.push({ role, content: [{ type: 'text', text: body }] });
  }
  if (out[0]?.role === 'assistant') out.unshift({ role: 'user', content: [{ type: 'text', text: '(bắt đầu)' }] });
  return out;
}

type Outcome = 'done' | 'limit' | 'auth' | 'busy' | 'interrupted';

export async function runTurn(
  deps: Deps,
  o: { projectId: string; kind: ConversationKind; key: { apiKey: string; model: string }; emit: (e: SseEvent) => Promise<void> },
): Promise<void> {
  const { emit } = o;
  const conv = await ensureConversation(deps, o.projectId, o.kind);
  const io: TurnIo = {
    emit,
    async chip(content: MessageContent) {
      const m = await appendMessage(deps, o.projectId, conv.id, 'system_event', content);
      await emit({ event: 'system_event', data: { message: toMessageDto(m) } });
    },
  };

  let session: Session | null = null;
  const stepTexts: string[] = [];
  let outcome: Outcome = 'done';
  try {
    session = await SESSIONS[o.kind](deps, await reloadProject(deps, o.projectId), io);
    const messages = historyToAi(await listMessages(deps, conv.id));
    const last = messages[messages.length - 1];
    if (last?.role === 'user' && session.attachments.length) last.content.unshift(...session.attachments);
    outcome = await loop(deps, o.key, session, messages, stepTexts, emit);
  } catch (e) {
    outcome = classify(e);
    if (outcome === 'interrupted' && !(e instanceof AiError)) console.error('agent turn failed', e);
  }

  const text = stepTexts.filter((t) => t.trim()).join('\n\n');
  try {
    if (session) await session.finish(outcome === 'done');
    if (outcome === 'auth') {
      await markKeyInvalid(deps);
      await emit({ event: 'error', data: { code: 'NO_VALID_KEY', message_vi: NO_KEY_MESSAGE } });
    } else if (outcome === 'busy') {
      await io.chip({ text: BUSY_MESSAGE, retry: true });
      await emit({ event: 'error', data: { code: 'AI_BUSY', message_vi: BUSY_MESSAGE } });
    } else {
      const extras = session?.messageExtras() ?? {};
      if (outcome === 'interrupted') {
        await appendMessage(deps, o.projectId, conv.id, 'assistant', { text, interrupted: true, ...extras });
        await emit({ event: 'error', data: { code: 'AI_ERROR', message_vi: 'Kết nối với AI bị ngắt, bạn bấm Thử lại nhé' } });
      } else if (text || Object.keys(extras).length) {
        await appendMessage(deps, o.projectId, conv.id, 'assistant', { text, ...extras });
      }
      if (outcome === 'limit') await io.chip({ text: TOOL_LIMIT_CHIP });
    }
  } catch (e) {
    console.error('agent turn finish failed', e);
    await emit({ event: 'error', data: { code: 'AI_ERROR', message_vi: 'Có lỗi khi lưu kết quả, bạn thử lại nhé' } });
  }
  await emit({ event: 'done', data: { project: await projectDtoById(deps, o.projectId) } });
}

function classify(e: unknown): Outcome {
  if (e instanceof AiError) return e.kind === 'auth' ? 'auth' : e.kind === 'busy' ? 'busy' : 'interrupted';
  return 'interrupted';
}

async function loop(
  deps: Deps, key: { apiKey: string; model: string }, session: Session, messages: AiMessage[], stepTexts: string[],
  emit: (e: SseEvent) => Promise<void>,
): Promise<Outcome> {
  let toolCalls = 0;
  for (;;) {
    const idx = stepTexts.push('') - 1;
    let content: AiBlock[] = [];
    let stopReason = 'end_turn';
    for await (const ev of deps.ai.stream({
      apiKey: key.apiKey, model: key.model, system: session.system, messages, tools: session.tools,
      webSearch: session.webSearch, maxTokens: MAX_TOKENS,
    })) {
      if (ev.type === 'text_delta') {
        stepTexts[idx] += ev.text;
        await emit({ event: 'text_delta', data: { text: ev.text } });
      } else {
        content = ev.content;
        stopReason = ev.stopReason;
      }
    }
    if (content.length) messages.push({ role: 'assistant', content });

    const uses = content.filter((b): b is Extract<AiBlock, { type: 'tool_use' }> => b.type === 'tool_use');
    if (uses.length) {
      const results: AiBlock[] = [];
      for (const u of uses) {
        const r = await runTool(session, u.name, u.input);
        results.push({ type: 'tool_result', toolUseId: u.id, content: r.content, isError: r.isError });
        if (++toolCalls >= MAX_TOOL_CALLS) return 'limit';
      }
      messages.push({ role: 'user', content: results });
      continue;
    }
    if (stopReason === 'pause_turn') continue;
    const feedback = await session.afterModelDone();
    if (!feedback) return 'done';
    messages.push({ role: 'user', content: [{ type: 'text', text: feedback }] });
  }
}

async function runTool(session: Session, name: string, input: unknown) {
  try {
    return await session.exec(name, input);
  } catch (e) {
    if (e instanceof ToolError || e instanceof DomainError) return { content: e.message, isError: true };
    throw e;
  }
}
