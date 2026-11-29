// API contract shared by the Hono API (src/api) and the React app (src/app).
// Paths are relative to the API base ("/api"). Errors: { error: { code, message_vi } }.

export type ApiKeyStatus = 'none' | 'valid' | 'invalid';
export type ProjectStatus = 'draft' | 'interviewing_ui' | 'drawn' | 'spec_interview' | 'spec_ready';
export type LastScreen = 'tao-giao-dien' | 'ban-lam-viec' | 'trien-khai';
export type ConversationKind = 'create_ui' | 'spec';
export type FeatureState = 'chua-lam' | 'dang-lam' | 'xong';
export type SiteVersionCause =
  | 'ai_draw' | 'ai_edit_block' | 'ai_edit_global' | 'manual_edit' | 'part_insert' | 'feature_delete' | 'undo';
export type BusinessFileKind = 'ui_zip' | 'ui_folder' | 'business';
export type GroupSlug = 'ban-hang' | 'quan-ly' | 'ca-nhan' | 'dat-lich' | 'landing';

export type ErrorCode =
  | 'VALIDATION' | 'NOT_FOUND' | 'CONFLICT' | 'TOO_LARGE' | 'UNSUPPORTED_TYPE' | 'NO_VALID_KEY'
  | 'AI_BUSY' | 'AI_ERROR' | 'KEY_REJECTED' | 'PROVIDER_UNREACHABLE' | 'FRAME_LOCKED'
  | 'NOTHING_TO_UNDO' | 'TOO_MANY_FILES' | 'NOT_A_PART' | 'FORBIDDEN';

export interface ApiErrorBody { error: { code: ErrorCode; message_vi: string } }

// A-01..A-03
export interface SettingsDto { api_key_status: ApiKeyStatus; last4: string | null }

// A-04..A-08
export interface FrameGroupDto { slug: GroupSlug; code_prefix: string; name_vi: string; icon: string }
export interface FrameDto {
  id: string; code: string; group: GroupSlug; name: string; description: string;
  /** Path (relative to API base) of the frame's index.html, e.g. "/frames/<id>/preview/index.html" */
  thumb_url: string;
}

export interface Feature { id: string; ten: string; thu_tu: number; trang_thai: FeatureState }

// A-09..A-13
export interface ProjectCardDto {
  id: string; name: string; frame_code: string | null; feature_count: number;
  updated_at: string; last_screen: LastScreen; status: ProjectStatus;
  /** "/projects/<id>/site/index.html" when a site exists, else null */
  thumb_url: string | null;
}
export interface ProjectDto {
  id: string; name: string; slug: string; status: ProjectStatus; last_screen: LastScreen;
  frame_id: string | null; frame_code: string | null;
  /** "/projects/<id>/logo" when a logo exists */
  logo_url: string | null;
  has_site: boolean; site_version_seq: number | null; can_undo: boolean;
  /** features of the current site version (or of the pre-draw working copy), all states */
  features: Feature[];
  created_at: string; updated_at: string;
}
export interface CreateProjectBody { origin: 'tao' | 'trien-khai'; name?: string }
export interface PatchProjectBody { name?: string; frame_id?: string | null; last_screen?: LastScreen }

// A-15
export interface MessageDto {
  id: string; seq: number; role: 'user' | 'assistant' | 'system_event'; created_at: string;
  content: MessageContent;
}
export interface MessageContent {
  text: string;
  /** assistant turn was cut by a network/provider failure; UI shows "(bị ngắt)" + Thử lại */
  interrupted?: boolean;
  /** assistant called request_draw_approval in this turn → render the two approval buttons */
  approval_requested?: boolean;
  /** spec produced in this turn → render a download card */
  spec?: { id: string; file_name: string };
  /** system_event: retry chip (AI busy) */
  retry?: boolean;
  attachments?: { kind: 'image' | 'file'; name: string }[];
}
export interface ConversationDto { kind: ConversationKind; messages: MessageDto[] }

// A-16/A-17 SSE events. `data` is JSON.
export type SseEvent =
  | { event: 'text_delta'; data: { text: string } }
  | { event: 'system_event'; data: { message: MessageDto } }
  | { event: 'features_updated'; data: { features: Feature[] } }
  | { event: 'site_updated'; data: { version_seq: number; cause: SiteVersionCause; drawn: boolean } }
  | { event: 'approval_requested'; data: Record<string, never> }
  | { event: 'spec_ready'; data: { spec_id: string; file_name: string } }
  | { event: 'error'; data: { code: ErrorCode; message_vi: string } }
  | { event: 'done'; data: { project: ProjectDto } };

// A-19
export type EditOp =
  | { op: 'edit_text'; target_ids: [string]; payload: { texts: { index: number; text: string }[] } }
  | { op: 'set_color'; target_ids: [string]; payload: { property: 'color' | 'background-color'; variable?: string; custom?: string } }
  | { op: 'duplicate'; target_ids: [string]; payload?: Record<string, never> }
  | { op: 'delete'; target_ids: string[]; payload?: Record<string, never> }
  | { op: 'move'; target_ids: [string]; payload: { parent_id: string; before_id: string | null } }
  | { op: 'insert_part'; target_ids: []; payload: { part: { source: 'builtin' | 'custom'; id: string }; parent_id: string; before_id: string | null } };
export interface VersionDto { version_seq: number; can_undo: boolean; features: Feature[] }

// A-20
export interface AiEditBody { target_ids: string[]; request: string }

// A-24..A-28
export interface BuiltinPartDto { id: string; name: string; icon: string; html: string }
export interface CustomPartDto {
  id: string; name: string; icon: string; html: string; css: string;
  origin: 'ai_created' | 'imported'; created_at: string;
}

// A-29..A-32
export interface BusinessFileDto {
  id: string; file_name: string; mime: string; size_bytes: number; kind: BusinessFileKind;
  created_at: string; sent_to_ai: boolean;
}

// A-33
export interface SpecDto { id: string; file_name: string; created_at: string }
