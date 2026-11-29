import { and, asc, eq, gt, max } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import type { ConversationKind, MessageContent, MessageDto } from '../../shared/contract';
import { conversations, messages } from '../db/schema';
import type { Deps } from '../ports';
import { touchProject } from './projects';

export type MessageRow = typeof messages.$inferSelect;

export async function findConversation(deps: Deps, pid: string, kind: ConversationKind) {
  const [row] = await deps.db.select().from(conversations).where(and(eq(conversations.projectId, pid), eq(conversations.kind, kind)));
  return row ?? null;
}

export async function ensureConversation(deps: Deps, pid: string, kind: ConversationKind) {
  const found = await findConversation(deps, pid, kind);
  if (found) return found;
  const row = { id: uuidv7(), projectId: pid, kind };
  await deps.db.insert(conversations).values(row).onConflictDoNothing();
  return (await findConversation(deps, pid, kind))!;
}

export async function listMessages(deps: Deps, conversationId: string) {
  return deps.db.select().from(messages).where(eq(messages.conversationId, conversationId)).orderBy(asc(messages.seq));
}

export async function appendMessage(
  deps: Deps, pid: string, conversationId: string, role: MessageRow['role'], content: MessageContent,
): Promise<MessageRow> {
  const [{ m }] = await deps.db.select({ m: max(messages.seq) }).from(messages).where(eq(messages.conversationId, conversationId));
  const row: MessageRow = { id: uuidv7(), conversationId, role, content, seq: (m ?? 0) + 1, createdAt: deps.now() };
  await deps.db.insert(messages).values(row);
  await touchProject(deps, pid);
  return row;
}

export async function deleteMessagesAfter(deps: Deps, conversationId: string, seq: number) {
  await deps.db.delete(messages).where(and(eq(messages.conversationId, conversationId), gt(messages.seq, seq)));
}

export const toMessageDto = (m: MessageRow): MessageDto => ({
  id: m.id, seq: m.seq, role: m.role, created_at: m.createdAt.toISOString(), content: m.content,
});

/** Posts a green system chip into a project's conversation (creating it when needed). */
export async function postSystemChip(deps: Deps, pid: string, kind: ConversationKind, content: MessageContent) {
  const conv = await ensureConversation(deps, pid, kind);
  return appendMessage(deps, pid, conv.id, 'system_event', content);
}
