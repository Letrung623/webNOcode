import { boolean, integer, jsonb, pgTable, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';
import type { Feature, MessageContent } from '../../shared/contract';

// Keep in sync with schema.sql.
const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

export const appSettings = pgTable('app_settings', {
  id: integer('id').primaryKey(),
  apiKey: text('api_key'),
  apiKeyLast4: text('api_key_last4'),
  apiKeyStatus: text('api_key_status', { enum: ['none', 'valid', 'invalid'] }).notNull().default('none'),
  apiKeyCheckedAt: ts('api_key_checked_at'),
  aiModel: text('ai_model').notNull().default('claude-sonnet-5-5'),
});

export const frameGroups = pgTable('frame_groups', {
  slug: text('slug', { enum: ['ban-hang', 'quan-ly', 'ca-nhan', 'dat-lich', 'landing'] }).primaryKey(),
  codePrefix: text('code_prefix').notNull(),
  nameVi: text('name_vi').notNull(),
  skillFrameId: text('skill_frame_id').notNull(),
  icon: text('icon').notNull(),
  sortOrder: integer('sort_order').notNull(),
});

export const frames = pgTable('frames', {
  id: text('id').primaryKey(),
  groupSlug: text('group_slug').notNull(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  description: text('description').notNull(),
  /** FileStore prefix of the extracted folder, e.g. "frames/<id>/" */
  folderPath: text('folder_path').notNull(),
  createdAt: ts('created_at').notNull(),
  deletedAt: ts('deleted_at'),
});

export const projects = pgTable('projects', {
  id: text('id').primaryKey(),
  ownerId: text('owner_id'),
  name: text('name').notNull(),
  slug: text('slug').notNull(),
  /** true once the name came from the user or set_project_name (BR-08) */
  nameIsCustom: boolean('name_is_custom').notNull().default(false),
  frameId: text('frame_id'),
  frameCodeSnapshot: text('frame_code_snapshot'),
  /** true when the AI chose the frame itself (BR-11 chip wording) */
  frameChosenByAi: boolean('frame_chosen_by_ai').notNull().default(false),
  logoPath: text('logo_path'),
  /** logo uploaded but not yet attached to an AI turn (UC-06) */
  logoPending: boolean('logo_pending').notNull().default(false),
  palette: jsonb('palette'),
  status: text('status', { enum: ['draft', 'interviewing_ui', 'drawn', 'spec_interview', 'spec_ready'] }).notNull().default('draft'),
  lastScreen: text('last_screen', { enum: ['tao-giao-dien', 'ban-lam-viec', 'trien-khai'] }).notNull().default('tao-giao-dien'),
  currentSiteVersionId: text('current_site_version_id'),
  createdAt: ts('created_at').notNull(),
  updatedAt: ts('updated_at').notNull(),
});

export const conversations = pgTable('conversations', {
  id: text('id').primaryKey(),
  projectId: text('project_id').notNull(),
  kind: text('kind', { enum: ['create_ui', 'spec'] }).notNull(),
}, (t) => [uniqueIndex('conversations_project_kind').on(t.projectId, t.kind)]);

export const messages = pgTable('messages', {
  id: text('id').primaryKey(),
  conversationId: text('conversation_id').notNull(),
  role: text('role', { enum: ['user', 'assistant', 'system_event'] }).notNull(),
  content: jsonb('content').$type<MessageContent>().notNull(),
  seq: integer('seq').notNull(),
  createdAt: ts('created_at').notNull(),
}, (t) => [uniqueIndex('messages_conv_seq').on(t.conversationId, t.seq)]);

export const siteVersions = pgTable('site_versions', {
  id: text('id').primaryKey(),
  projectId: text('project_id').notNull(),
  seq: integer('seq').notNull(),
  /** path → sha256 hex of blob stored at projects/<pid>/blobs/<sha> */
  manifest: jsonb('manifest').$type<Record<string, string>>().notNull(),
  cause: text('cause', { enum: ['ai_draw', 'ai_edit_block', 'ai_edit_global', 'manual_edit', 'part_insert', 'feature_delete', 'undo'] }).notNull(),
  /** seq of the version that undo from this one restores (null = nothing to undo) */
  prevSeq: integer('prev_seq'),
  createdAt: ts('created_at').notNull(),
}, (t) => [uniqueIndex('site_versions_project_seq').on(t.projectId, t.seq)]);

export const customParts = pgTable('custom_parts', {
  id: text('id').primaryKey(),
  projectId: text('project_id').notNull(),
  name: text('name').notNull(),
  icon: text('icon').notNull().default('🧩'),
  html: text('html').notNull(),
  css: text('css').notNull().default(''),
  origin: text('origin', { enum: ['ai_created', 'imported'] }).notNull(),
  createdAt: ts('created_at').notNull(),
});

export const businessFiles = pgTable('business_files', {
  id: text('id').primaryKey(),
  projectId: text('project_id').notNull(),
  fileName: text('file_name').notNull(),
  mime: text('mime').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  /** FileStore key of the original bytes */
  path: text('path').notNull(),
  /** FileStore key of the cached text conversion (BR-23), if any */
  convertedPath: text('converted_path'),
  kind: text('kind', { enum: ['ui_zip', 'ui_folder', 'business'] }).notNull(),
  sentToAiAt: ts('sent_to_ai_at'),
  createdAt: ts('created_at').notNull(),
  removedAt: ts('removed_at'),
});

export const specDocuments = pgTable('spec_documents', {
  id: text('id').primaryKey(),
  projectId: text('project_id').notNull(),
  fileName: text('file_name').notNull(),
  content: text('content').notNull(),
  createdAt: ts('created_at').notNull(),
});

export type FeatureList = Feature[];
