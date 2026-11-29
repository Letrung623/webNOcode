// Local AI calls (BR-17: block edit, part create, part import): one tool forces a structured result,
// the caller validates it, and an invalid result is retried once.
import { DomainError } from '../domain';
import { ApiError } from '../http';
import { AiError, type AiBlock, type AiMessage, type AiToolDef, type Deps } from '../ports';
import { markKeyInvalid, NO_KEY_MESSAGE } from '../services/settings';

export const LOCAL_FAIL_MESSAGE = 'AI chưa sửa được, bạn thử nói cách khác nhé';
export const BUSY_MESSAGE = 'AI đang bận, thử lại sau ít phút';

/** Thrown by an `accept` callback to reject a model result with feedback for the retry. */
export class RejectedResult extends Error {}

export async function aiErrorToApi(deps: Deps, e: unknown): Promise<never> {
  if (e instanceof AiError) {
    if (e.kind === 'auth') {
      await markKeyInvalid(deps);
      throw new ApiError(424, 'NO_VALID_KEY', NO_KEY_MESSAGE);
    }
    if (e.kind === 'busy') throw new ApiError(429, 'AI_BUSY', BUSY_MESSAGE);
    throw new ApiError(502, 'AI_ERROR', 'AI gặp lỗi, bạn thử lại nhé');
  }
  throw e;
}

export async function collectStep(deps: Deps, req: Parameters<Deps['ai']['stream']>[0]) {
  for await (const ev of deps.ai.stream(req)) if (ev.type === 'message') return ev;
  throw new AiError('network', 'no message');
}

export async function localAi<T>(
  deps: Deps,
  key: { apiKey: string; model: string },
  opts: { system: string; userText: string; tool: AiToolDef; accept: (input: unknown) => T | Promise<T> },
): Promise<T> {
  const messages: AiMessage[] = [{ role: 'user', content: [{ type: 'text', text: opts.userText }] }];
  for (let attempt = 0; attempt < 2; attempt++) {
    let msg;
    try {
      msg = await collectStep(deps, { apiKey: key.apiKey, model: key.model, system: opts.system, messages, tools: [opts.tool], maxTokens: 16000 });
    } catch (e) {
      return aiErrorToApi(deps, e);
    }
    const call = msg.content.find((b): b is Extract<AiBlock, { type: 'tool_use' }> => b.type === 'tool_use' && b.name === opts.tool.name);
    let feedback: string;
    if (!call) {
      feedback = `Bạn phải gọi tool ${opts.tool.name} để trả kết quả.`;
    } else {
      try {
        return await opts.accept(call.input);
      } catch (e) {
        if (!(e instanceof RejectedResult) && !(e instanceof DomainError)) throw e;
        feedback = `Kết quả bị từ chối: ${(e as Error).message}. Chỉ sửa đúng phần được giao rồi gọi lại ${opts.tool.name}.`;
      }
    }
    messages.push({ role: 'assistant', content: msg.content.length ? msg.content : [{ type: 'text', text: '(trống)' }] });
    const reply: AiBlock[] = msg.content
      .filter((b): b is Extract<AiBlock, { type: 'tool_use' }> => b.type === 'tool_use')
      .map((b) => ({ type: 'tool_result', toolUseId: b.id, content: feedback, isError: true }));
    messages.push({ role: 'user', content: reply.length ? reply : [{ type: 'text', text: feedback }] });
  }
  throw new ApiError(502, 'AI_ERROR', LOCAL_FAIL_MESSAGE);
}
