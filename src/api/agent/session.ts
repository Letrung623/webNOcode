import type { MessageContent, SseEvent } from '../../shared/contract';
import type { AiBlock, AiToolDef, Deps } from '../ports';
import type { ProjectRow } from '../services/projects';

export interface TurnIo {
  emit(e: SseEvent): Promise<void>;
  /** Persists a system chip in this conversation and streams it. */
  chip(content: MessageContent): Promise<void>;
}

export interface ToolOutcome { content: string; isError?: boolean }

/** One kind of agent (create_ui or spec): its prompt, tools and how a turn's work is saved. */
export interface Session {
  system: string;
  tools: AiToolDef[];
  webSearch: boolean;
  /** Blocks attached to the current user message (logo, new business files). */
  attachments: AiBlock[];
  exec(name: string, input: unknown): Promise<ToolOutcome>;
  /** The model ended its turn. Returns feedback to continue the same turn (check fix round), or null. */
  afterModelDone(): Promise<string | null>;
  /** Saves the turn's work. `complete` is false when the turn was cut (error, tool limit). */
  finish(complete: boolean): Promise<void>;
  /** Extra fields stored on the assistant message. */
  messageExtras(): Partial<MessageContent>;
}

export type SessionFactory = (deps: Deps, project: ProjectRow, io: TurnIo) => Promise<Session>;

export const tool = (name: string, description: string, properties: Record<string, unknown> = {}, required: string[] = []): AiToolDef => ({
  name, description, inputSchema: { type: 'object', properties, required, additionalProperties: false },
});
