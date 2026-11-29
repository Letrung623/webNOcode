import { useCallback, useEffect, useRef, useState } from 'react';
import type { ConversationKind, Feature, MessageDto, ProjectDto, SiteVersionCause } from '../../shared/contract';
import { api, isKeyError, type ApiError } from '../api/client';
import { useShell } from '../ui/shell';

export interface TurnHandlers {
  onFeatures?(features: Feature[]): void;
  onSite?(e: { version_seq: number; cause: SiteVersionCause; drawn: boolean }): void;
  onProject?(p: ProjectDto): void;
}

export interface ChatView {
  messages: MessageDto[];
  /** The user's message of the running turn, shown until the server copy arrives. */
  pending: string | null;
  /** system_event messages that arrived during the running turn. */
  live: MessageDto[];
  streamText: string;
  running: boolean;
  /** The running turn follows a draw approval: show "AI đang vẽ…". */
  drawing: boolean;
}

export type SendResult = 'ok' | 'no-key' | 'error';

const KEY_CODES = new Set(['NO_VALID_KEY', 'KEY_REJECTED']);

/** One conversation (create_ui or spec) of a project: history, streaming turn, retry. */
export function useConversation(projectId: string | null, kind: ConversationKind, handlers: TurnHandlers = {}) {
  const { toast, openNoKey, requireKey } = useShell();
  const [view, setView] = useState<ChatView>({ messages: [], pending: null, live: [], streamText: '', running: false, drawing: false });
  const h = useRef(handlers);
  h.current = handlers;
  const busy = useRef(false);

  const reload = useCallback(async (id: string) => {
    try {
      const c = await api.conversation(id, kind);
      setView((v) => ({ ...v, messages: c.messages }));
    } catch { /* new project: no conversation yet */ }
  }, [kind]);

  useEffect(() => {
    if (projectId) void reload(projectId);
    else setView((v) => ({ ...v, messages: [] }));
  }, [projectId, reload]);

  const run = useCallback(async (id: string, start: () => ReturnType<typeof api.retry>, pending: string | null, drawing: boolean): Promise<SendResult> => {
    if (busy.current) return 'error';
    if (!requireKey()) return 'no-key';
    busy.current = true;
    setView((v) => ({ ...v, pending, live: [], streamText: '', running: true, drawing }));
    let result: SendResult = 'ok';
    try {
      const events = await start();
      for await (const ev of events) {
        switch (ev.event) {
          case 'text_delta': setView((v) => ({ ...v, streamText: v.streamText + ev.data.text })); break;
          case 'system_event': setView((v) => ({ ...v, live: [...v.live, ev.data.message] })); break;
          case 'features_updated': h.current.onFeatures?.(ev.data.features); break;
          case 'site_updated': h.current.onSite?.(ev.data); break;
          case 'done': h.current.onProject?.(ev.data.project); break;
          case 'error':
            if (KEY_CODES.has(ev.data.code)) { result = 'no-key'; openNoKey(); }
            else { result = 'error'; if (ev.data.code !== 'AI_BUSY') toast(ev.data.message_vi); }
            break;
          default: break;
        }
      }
    } catch (e) {
      const err = e as ApiError;
      if (isKeyError(err)) { result = 'no-key'; openNoKey(); }
      else { result = 'error'; toast(err.message); }
    }
    await reload(id);
    setView((v) => ({ ...v, pending: null, live: [], streamText: '', running: false, drawing: false }));
    busy.current = false;
    return result;
  }, [reload, requireKey, openNoKey, toast]);

  const send = useCallback((id: string, text: string, drawing = false) =>
    run(id, () => api.sendMessage(id, kind, text), text, drawing), [run, kind]);
  const retry = useCallback((id: string, drawing = false) =>
    run(id, () => api.retry(id, kind), null, drawing), [run, kind]);

  return { view, send, retry, reload };
}

/** The latest assistant message asked to approve drawing, and nothing came after it but system chips. */
export function approvalPending(messages: MessageDto[]): boolean {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role === 'user') return false;
    if (m.role === 'assistant') return !!m.content.approval_requested;
  }
  return false;
}

/** The last turn ended busy or cut off, so "Thử lại" (A-17) applies. */
export function canRetry(messages: MessageDto[]): boolean {
  const last = messages[messages.length - 1];
  if (!last) return false;
  return (last.role === 'system_event' && !!last.content.retry) || (last.role === 'assistant' && !!last.content.interrupted);
}
