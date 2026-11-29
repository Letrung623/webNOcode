CREATE TABLE IF NOT EXISTS app_settings (
  id integer PRIMARY KEY,
  api_key text,
  api_key_last4 text,
  api_key_status text NOT NULL DEFAULT 'none' CHECK (api_key_status IN ('none','valid','invalid')),
  api_key_checked_at timestamptz,
  ai_model text NOT NULL DEFAULT 'claude-sonnet-5-5'
);

CREATE TABLE IF NOT EXISTS frame_groups (
  slug text PRIMARY KEY,
  code_prefix text NOT NULL UNIQUE,
  name_vi text NOT NULL,
  skill_frame_id text NOT NULL,
  icon text NOT NULL,
  sort_order integer NOT NULL
);

CREATE TABLE IF NOT EXISTS frames (
  id text PRIMARY KEY,
  group_slug text NOT NULL REFERENCES frame_groups(slug),
  code text NOT NULL UNIQUE CHECK (code ~ '^(BH|QL|CN|DL|LP)-[0-9]{2,}$'),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
  description text NOT NULL CHECK (char_length(description) BETWEEN 1 AND 160),
  folder_path text NOT NULL,
  created_at timestamptz NOT NULL,
  deleted_at timestamptz
);

CREATE TABLE IF NOT EXISTS projects (
  id text PRIMARY KEY,
  owner_id text,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  slug text NOT NULL,
  name_is_custom boolean NOT NULL DEFAULT false,
  frame_id text REFERENCES frames(id),
  frame_code_snapshot text,
  frame_chosen_by_ai boolean NOT NULL DEFAULT false,
  logo_path text,
  logo_pending boolean NOT NULL DEFAULT false,
  palette jsonb,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','interviewing_ui','drawn','spec_interview','spec_ready')),
  last_screen text NOT NULL DEFAULT 'tao-giao-dien' CHECK (last_screen IN ('tao-giao-dien','ban-lam-viec','trien-khai')),
  current_site_version_id text,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS conversations (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('create_ui','spec'))
);
CREATE UNIQUE INDEX IF NOT EXISTS conversations_project_kind ON conversations(project_id, kind);

CREATE TABLE IF NOT EXISTS messages (
  id text PRIMARY KEY,
  conversation_id text NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('user','assistant','system_event')),
  content jsonb NOT NULL,
  seq integer NOT NULL,
  created_at timestamptz NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS messages_conv_seq ON messages(conversation_id, seq);

CREATE TABLE IF NOT EXISTS site_versions (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  seq integer NOT NULL,
  manifest jsonb NOT NULL,
  cause text NOT NULL CHECK (cause IN ('ai_draw','ai_edit_block','ai_edit_global','manual_edit','part_insert','feature_delete','undo')),
  prev_seq integer,
  created_at timestamptz NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS site_versions_project_seq ON site_versions(project_id, seq);

CREATE TABLE IF NOT EXISTS custom_parts (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 40),
  icon text NOT NULL DEFAULT '🧩',
  html text NOT NULL,
  css text NOT NULL DEFAULT '',
  origin text NOT NULL CHECK (origin IN ('ai_created','imported')),
  created_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS business_files (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  file_name text NOT NULL,
  mime text NOT NULL,
  size_bytes integer NOT NULL CHECK (size_bytes <= 26214400),
  path text NOT NULL,
  converted_path text,
  kind text NOT NULL CHECK (kind IN ('ui_zip','ui_folder','business')),
  sent_to_ai_at timestamptz,
  created_at timestamptz NOT NULL,
  removed_at timestamptz
);

CREATE TABLE IF NOT EXISTS spec_documents (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  file_name text NOT NULL,
  content text NOT NULL,
  created_at timestamptz NOT NULL
);
