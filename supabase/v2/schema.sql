-- Tech Radar V2 schema, rebuilt from the live catalog on 2026-11-20. Apply to an EMPTY Supabase project.
SET check_function_bodies = false;
SET search_path = public, extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS "uuid-ossp" WITH SCHEMA extensions;

CREATE TYPE public.app_role AS ENUM ('admin', 'user', 'editor', 'viewer');

CREATE SEQUENCE public.notification_outbox_id_seq AS bigint START WITH 1 INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1;

CREATE SEQUENCE public.notifications_id_seq AS bigint START WITH 1 INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1;

CREATE SEQUENCE public.review_cycle_policy_id_seq AS bigint START WITH 1 INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1;

CREATE SEQUENCE public.review_events_id_seq AS bigint START WITH 1 INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1;

CREATE SEQUENCE public.team_webhook_queue_id_seq AS bigint START WITH 1 INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1;

CREATE TABLE public.admin_activity (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  user_id uuid,
  email text,
  action text NOT NULL,
  target text,
  details text,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  source text DEFAULT 'database'::text NOT NULL,
  outcome text DEFAULT 'success'::text NOT NULL,
  trusted boolean DEFAULT true NOT NULL,
  tx_id bigint DEFAULT txid_current(),
  request_id text DEFAULT "left"(((NULLIF(current_setting('request.headers'::text, true), ''::text))::jsonb ->> 'x-request-id'::text), 100)
);

CREATE TABLE public.admin_bootstrap (
  id smallint DEFAULT 1 NOT NULL,
  user_id uuid NOT NULL,
  performed_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.admin_change_reviews (
  activity_id uuid NOT NULL,
  reviewer uuid NOT NULL,
  verdict text NOT NULL,
  note text,
  created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.admin_credential_requests (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  target_user uuid NOT NULL,
  requested_by uuid NOT NULL,
  action text NOT NULL,
  new_email text,
  status text DEFAULT 'pending'::text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  decided_by uuid,
  decided_at timestamp with time zone,
  expires_at timestamp with time zone DEFAULT (now() + '24:00:00'::interval) NOT NULL
);

CREATE TABLE public.ai_account_blocks (
  user_id uuid NOT NULL,
  blocked_until timestamp with time zone NOT NULL,
  reason text NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.ai_block_history (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  user_id uuid NOT NULL,
  reason text NOT NULL,
  blocked_at timestamp with time zone DEFAULT now() NOT NULL,
  expires_at timestamp with time zone NOT NULL,
  released_at timestamp with time zone,
  released_by uuid
);

CREATE TABLE public.ai_budget_settings (
  id smallint DEFAULT 1 NOT NULL,
  user_per_minute integer DEFAULT 6 NOT NULL,
  user_daily integer DEFAULT 100 NOT NULL,
  user_monthly integer DEFAULT 1500 NOT NULL,
  org_daily integer DEFAULT 1000 NOT NULL,
  org_monthly integer DEFAULT 20000 NOT NULL,
  org_monthly_usd numeric(10,2) DEFAULT 20 NOT NULL,
  user_concurrent integer DEFAULT 2 NOT NULL,
  org_concurrent integer DEFAULT 10 NOT NULL,
  max_input_chars integer DEFAULT 12000 NOT NULL,
  max_output_tokens integer DEFAULT 800 NOT NULL,
  timeout_ms integer DEFAULT 30000 NOT NULL,
  alert_pct integer DEFAULT 80 NOT NULL,
  breaker_failures integer DEFAULT 5 NOT NULL,
  breaker_cooldown_s integer DEFAULT 120 NOT NULL,
  log_prompts boolean DEFAULT false NOT NULL,
  consecutive_failures integer DEFAULT 0 NOT NULL,
  breaker_open_until timestamp with time zone,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_by uuid,
  warning_thresholds integer[] DEFAULT ARRAY[70, 85, 95] NOT NULL
);

CREATE TABLE public.ai_model_prices (
  model text NOT NULL,
  input_usd_per_mtok numeric(12,6) NOT NULL,
  output_usd_per_mtok numeric(12,6) NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_by uuid
);

CREATE TABLE public.ai_price_versions (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  model text NOT NULL,
  input_usd_per_mtok numeric(12,6) NOT NULL,
  output_usd_per_mtok numeric(12,6) NOT NULL,
  effective_at timestamp with time zone NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  created_by uuid,
  reason text NOT NULL
);

CREATE TABLE public.ai_provider_settings (
  id integer DEFAULT 1 NOT NULL,
  base_url text DEFAULT 'https://openrouter.ai/api/v1'::text NOT NULL,
  model text DEFAULT 'meta-llama/llama-3.3-70b-instruct:free'::text NOT NULL,
  api_key text DEFAULT ''::text NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  speed text DEFAULT 'balanced'::text NOT NULL,
  key_last4 text DEFAULT ''::text NOT NULL,
  key_updated_at timestamp with time zone,
  updated_by uuid,
  key_base_url text DEFAULT ''::text NOT NULL
);

CREATE TABLE public.ai_security_events (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  user_id uuid NOT NULL,
  code text NOT NULL,
  occurred_at timestamp with time zone DEFAULT now() NOT NULL,
  confidence text DEFAULT 'high'::text NOT NULL
);

CREATE TABLE public.ai_suggestion_requests (
  suggestion_id uuid NOT NULL,
  item_key text NOT NULL,
  request_id uuid NOT NULL,
  created_by uuid NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.ai_suggestions (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  kind text NOT NULL,
  item_id text,
  lang text DEFAULT 'en'::text NOT NULL,
  status text DEFAULT 'draft'::text NOT NULL,
  content jsonb NOT NULL,
  model text NOT NULL,
  provider_host text NOT NULL,
  prompt_version text NOT NULL,
  created_by uuid NOT NULL,
  reviewed_by uuid,
  review_note text DEFAULT ''::text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  reviewed_at timestamp with time zone,
  period text,
  item_status jsonb DEFAULT '{}'::jsonb NOT NULL,
  scheduled boolean DEFAULT false NOT NULL
);

CREATE TABLE public.ai_trends_requests (
  request_key text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.ai_trends_state (
  id integer NOT NULL,
  report jsonb,
  updated_at timestamp with time zone,
  period date,
  model text,
  provider_host text,
  paused text,
  lease_token uuid,
  lease_until timestamp with time zone,
  weekly_enabled boolean DEFAULT false NOT NULL,
  last_request text
);

CREATE TABLE public.ai_usage (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  user_id uuid NOT NULL,
  kind text NOT NULL,
  request_key text NOT NULL,
  status text DEFAULT 'running'::text NOT NULL,
  started_at timestamp with time zone DEFAULT now() NOT NULL,
  finished_at timestamp with time zone,
  latency_ms integer,
  input_chars integer DEFAULT 0 NOT NULL,
  output_chars integer,
  tokens_in integer,
  tokens_out integer,
  cost_usd numeric(12,6),
  error_code text,
  tokens_estimated boolean DEFAULT false NOT NULL,
  cost_hold_usd numeric(12,6) DEFAULT 0 NOT NULL,
  price_in_per_mtok numeric(12,6),
  price_out_per_mtok numeric(12,6),
  model text,
  provider text,
  cost_basis text DEFAULT 'legacy'::text NOT NULL,
  provider_request_ids text[] DEFAULT '{}'::text[] NOT NULL,
  call_count integer,
  price_version_id uuid
);

CREATE TABLE public.ai_usage_blocked (
  day date NOT NULL,
  code text NOT NULL,
  hits integer DEFAULT 0 NOT NULL
);

CREATE TABLE public.api_keys (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  name text NOT NULL,
  prefix text NOT NULL,
  key_hash text NOT NULL,
  scopes text[] NOT NULL,
  created_by uuid NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  expires_at timestamp with time zone,
  revoked_at timestamp with time zone,
  last_used_at timestamp with time zone
);

CREATE TABLE public.api_rate_limits (
  client_hash text NOT NULL,
  endpoint text NOT NULL,
  window_start timestamp with time zone NOT NULL,
  request_count integer DEFAULT 0 NOT NULL,
  limited_count integer DEFAULT 0 NOT NULL
);

CREATE TABLE public.assessment_criteria (
  key text NOT NULL,
  name_en text NOT NULL,
  name_ar text NOT NULL,
  weight integer NOT NULL,
  sort integer DEFAULT 0 NOT NULL,
  active boolean DEFAULT true NOT NULL
);

CREATE TABLE public.assistant_logs (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  user_id uuid NOT NULL,
  model text,
  question text,
  latency_ms integer,
  ok boolean DEFAULT true NOT NULL,
  rating smallint,
  created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.committee_actions (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  meeting_id uuid NOT NULL,
  description text NOT NULL,
  owner_member_id uuid,
  owner_name text DEFAULT ''::text NOT NULL,
  due_date date,
  status text DEFAULT 'open'::text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  agenda_item_id uuid
);

CREATE TABLE public.committee_agenda_items (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  meeting_id uuid NOT NULL,
  sort integer DEFAULT 0 NOT NULL,
  source_kind text NOT NULL,
  source_ref text,
  item_id text,
  title text NOT NULL,
  source_snapshot jsonb DEFAULT '{}'::jsonb NOT NULL,
  decision text,
  target_quadrant text,
  from_ring text,
  to_ring text,
  rationale text DEFAULT ''::text NOT NULL,
  vote_note text DEFAULT ''::text NOT NULL,
  decided_by uuid,
  decided_at timestamp with time zone,
  applied_change_event_id bigint,
  applied_at timestamp with time zone,
  applied_by uuid,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  proposal text,
  proposal_quadrant text,
  proposal_ring text,
  proposal_note text DEFAULT ''::text NOT NULL,
  outcome text,
  attachments jsonb DEFAULT '[]'::jsonb NOT NULL,
  vote_result text,
  override_reason text
);

CREATE TABLE public.committee_attendance (
  meeting_id uuid NOT NULL,
  member_id uuid NOT NULL,
  status text NOT NULL
);

CREATE TABLE public.committee_circulations (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  agenda_item_id uuid NOT NULL,
  opened_by uuid,
  opened_at timestamp with time zone DEFAULT now() NOT NULL,
  deadline timestamp with time zone NOT NULL,
  status text DEFAULT 'open'::text NOT NULL,
  closed_by uuid,
  closed_at timestamp with time zone
);

CREATE TABLE public.committee_comments (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  agenda_item_id uuid NOT NULL,
  author_id uuid,
  author_label text DEFAULT ''::text NOT NULL,
  body text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.committee_managers (
  user_id uuid NOT NULL,
  granted_by uuid,
  granted_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.committee_meetings (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  title text NOT NULL,
  meets_at timestamp with time zone NOT NULL,
  location text DEFAULT ''::text NOT NULL,
  period_label text DEFAULT ''::text NOT NULL,
  status text DEFAULT 'draft'::text NOT NULL,
  summary text DEFAULT ''::text NOT NULL,
  created_by uuid,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  finalized_at timestamp with time zone,
  finalized_by uuid
);

CREATE TABLE public.committee_members (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  full_name text NOT NULL,
  job_title text DEFAULT ''::text NOT NULL,
  email text NOT NULL,
  active boolean DEFAULT true NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_by uuid,
  role text DEFAULT 'member'::text NOT NULL,
  is_sample boolean DEFAULT false NOT NULL,
  user_id uuid
);

CREATE TABLE public.committee_minutes (
  meeting_id uuid NOT NULL,
  body_en text DEFAULT ''::text NOT NULL,
  body_ar text DEFAULT ''::text NOT NULL,
  updated_by uuid,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.committee_pack_emails (
  meeting_id uuid NOT NULL,
  meets_on date NOT NULL,
  claimed_at timestamp with time zone DEFAULT now() NOT NULL,
  recipients integer DEFAULT 0 NOT NULL
);

CREATE TABLE public.committee_recusals (
  agenda_item_id uuid NOT NULL,
  member_id uuid NOT NULL,
  kind text DEFAULT 'declared'::text NOT NULL,
  reason text DEFAULT ''::text NOT NULL,
  declared_by uuid,
  declared_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.committee_settings (
  id smallint DEFAULT 1 NOT NULL,
  cadence text DEFAULT 'quarterly'::text NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_by uuid,
  quorum smallint DEFAULT 0 NOT NULL,
  quorum_mode text DEFAULT 'auto'::text NOT NULL,
  majority_rule text DEFAULT 'simple'::text NOT NULL,
  notices_released boolean DEFAULT false NOT NULL,
  pack_days smallint DEFAULT 3 NOT NULL,
  minutes_per_item smallint DEFAULT 10 NOT NULL,
  email_released boolean DEFAULT false NOT NULL
);

CREATE TABLE public.committee_votes (
  agenda_item_id uuid NOT NULL,
  member_id uuid NOT NULL,
  vote text NOT NULL,
  recorded_by uuid,
  recorded_at timestamp with time zone DEFAULT now() NOT NULL,
  cast_by text DEFAULT 'proxy'::text NOT NULL
);

CREATE TABLE public.demo_snapshots (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  created_by uuid,
  note text DEFAULT ''::text NOT NULL,
  item_count integer DEFAULT 0 NOT NULL,
  data jsonb NOT NULL
);

CREATE TABLE public.dependency_advisories (
  fingerprint text NOT NULL,
  package text NOT NULL,
  version text NOT NULL,
  advisory_id text NOT NULL,
  severity text NOT NULL,
  exposure text NOT NULL,
  patched_version text,
  first_seen_at timestamp with time zone DEFAULT now() NOT NULL,
  last_seen_at timestamp with time zone DEFAULT now() NOT NULL,
  last_report_id bigint,
  notified_at timestamp with time zone
);

CREATE TABLE public.dependency_ingest_nonces (
  nonce text NOT NULL,
  received_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.dependency_monitor_settings (
  id boolean DEFAULT true NOT NULL,
  notices_enabled boolean DEFAULT false NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.dependency_scan_reports (
  id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  repository text NOT NULL,
  workflow text NOT NULL,
  run_id bigint NOT NULL,
  run_attempt integer NOT NULL,
  head_sha text NOT NULL,
  event text NOT NULL,
  scan_status text NOT NULL,
  incomplete_reasons text[] DEFAULT '{}'::text[] NOT NULL,
  counts jsonb DEFAULT '{}'::jsonb NOT NULL,
  received_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.digest_email_sends (
  user_id uuid NOT NULL,
  week date NOT NULL,
  code text NOT NULL,
  sent_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.editor_quadrants (
  user_id uuid NOT NULL,
  quadrant text NOT NULL,
  granted_by uuid,
  granted_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.email_server_settings (
  id boolean DEFAULT true NOT NULL,
  from_email text DEFAULT ''::text NOT NULL,
  from_name text DEFAULT ''::text NOT NULL,
  smtp_host text DEFAULT ''::text NOT NULL,
  smtp_port integer DEFAULT 587 NOT NULL,
  encryption text DEFAULT 'starttls'::text NOT NULL,
  username text DEFAULT ''::text NOT NULL,
  password text,
  enabled boolean DEFAULT false NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_by uuid
);

CREATE TABLE public.evaluation_reminder_email_sends (
  user_id uuid NOT NULL,
  month text NOT NULL,
  code text DEFAULT 'pending'::text NOT NULL,
  claimed_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.evaluation_reminder_runs (
  month text NOT NULL,
  ran_at timestamp with time zone DEFAULT now() NOT NULL,
  result jsonb DEFAULT '{}'::jsonb NOT NULL
);

CREATE TABLE public.evaluation_reminder_settings (
  id boolean DEFAULT true NOT NULL,
  stale_days integer DEFAULT 180 NOT NULL,
  delivery_released boolean DEFAULT false NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.external_references (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  item_id text NOT NULL,
  provider text NOT NULL,
  kind text NOT NULL,
  external_id text DEFAULT ''::text NOT NULL,
  url text NOT NULL,
  title text DEFAULT ''::text NOT NULL,
  status text DEFAULT 'pending'::text NOT NULL,
  source text DEFAULT 'manual'::text NOT NULL,
  created_by uuid DEFAULT auth.uid(),
  approved_by uuid,
  created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.feature_flag_events (
  id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  key text NOT NULL,
  old_enabled boolean NOT NULL,
  new_enabled boolean NOT NULL,
  old_audience text NOT NULL,
  new_audience text NOT NULL,
  reason text NOT NULL,
  actor uuid NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.feature_flags (
  key text NOT NULL,
  enabled boolean NOT NULL,
  audience text DEFAULT 'everyone'::text NOT NULL,
  updated_by uuid,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  reason text DEFAULT ''::text NOT NULL
);

CREATE TABLE public.feature_registry (
  key text NOT NULL,
  core boolean DEFAULT false NOT NULL,
  default_on boolean DEFAULT true NOT NULL,
  depends_on text[] DEFAULT '{}'::text[] NOT NULL,
  depends_on_any text[] DEFAULT '{}'::text[] NOT NULL
);

CREATE TABLE public.governance_policy (
  id boolean DEFAULT true NOT NULL,
  quorum integer DEFAULT 2 NOT NULL,
  allow_self_approval boolean DEFAULT false NOT NULL,
  allow_reopen boolean DEFAULT true NOT NULL,
  financial_default boolean DEFAULT false NOT NULL,
  sla_days jsonb DEFAULT '{"triage": 2, "security": 5, "committee": 7, "financial": 5, "architecture": 5}'::jsonb NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_by uuid,
  git_sync_mode text DEFAULT 'proposal'::text NOT NULL,
  allow_static_sync_secret boolean DEFAULT false NOT NULL
);

CREATE TABLE public.integration_connectors (
  key text NOT NULL,
  enabled boolean DEFAULT false NOT NULL,
  config jsonb DEFAULT '{}'::jsonb NOT NULL,
  sync_approved boolean DEFAULT false NOT NULL,
  status text DEFAULT 'not_configured'::text NOT NULL,
  last_test_at timestamp with time zone,
  last_sync_at timestamp with time zone,
  last_error text,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_by uuid
);

CREATE TABLE public.item_comments (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  item_id text NOT NULL,
  user_id uuid NOT NULL,
  body text NOT NULL,
  parent_id uuid,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  edited_at timestamp with time zone,
  hidden_by uuid,
  hidden_reason text
);

CREATE TABLE public.notification_outbox (
  id bigint DEFAULT nextval('notification_outbox_id_seq'::regclass) NOT NULL,
  event_key text NOT NULL,
  kind text NOT NULL,
  item_id text,
  payload jsonb DEFAULT '{}'::jsonb NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  processed_at timestamp with time zone,
  attempts integer DEFAULT 0 NOT NULL,
  last_error text
);

CREATE TABLE public.notification_preferences (
  user_id uuid NOT NULL,
  instant boolean DEFAULT true NOT NULL,
  digest text DEFAULT 'off'::text NOT NULL,
  email_requested boolean DEFAULT false NOT NULL,
  kinds text[] DEFAULT ARRAY['ring'::text, 'section'::text, 'security'::text, 'status'::text, 'removed'::text, 'updated'::text, 'edition'::text] NOT NULL,
  muted_item_ids text[] DEFAULT '{}'::text[] NOT NULL,
  unsubscribed_all boolean DEFAULT false NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  weekly_digest boolean DEFAULT false NOT NULL,
  weekly_digest_email boolean DEFAULT false NOT NULL,
  request_email boolean DEFAULT false NOT NULL
);

CREATE TABLE public.notifications (
  id bigint DEFAULT nextval('notifications_id_seq'::regclass) NOT NULL,
  user_id uuid NOT NULL,
  outbox_id bigint NOT NULL,
  dedupe_key text NOT NULL,
  kind text NOT NULL,
  item_id text,
  title_en text NOT NULL,
  title_ar text NOT NULL,
  delivery text DEFAULT 'instant'::text NOT NULL,
  email_status text DEFAULT 'not_requested'::text NOT NULL,
  read_at timestamp with time zone,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  evaluation_items jsonb DEFAULT '[]'::jsonb NOT NULL,
  feedback_items jsonb DEFAULT '[]'::jsonb NOT NULL,
  request_id uuid
);

CREATE TABLE public.ops_error_daily (
  group_id uuid NOT NULL,
  day date NOT NULL,
  n bigint DEFAULT 0 NOT NULL
);

CREATE TABLE public.ops_error_groups (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  fingerprint text NOT NULL,
  category text NOT NULL,
  severity text NOT NULL,
  environment text NOT NULL,
  app_version text DEFAULT ''::text NOT NULL,
  module text NOT NULL,
  message text NOT NULL,
  stack text DEFAULT ''::text NOT NULL,
  trust text NOT NULL,
  last_request_id text,
  occurrences bigint DEFAULT 1 NOT NULL,
  first_seen timestamp with time zone DEFAULT now() NOT NULL,
  last_seen timestamp with time zone DEFAULT now() NOT NULL,
  status text DEFAULT 'new'::text NOT NULL,
  status_by uuid,
  status_at timestamp with time zone
);

CREATE TABLE public.ops_health_checks (
  id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  service text NOT NULL,
  checked_at timestamp with time zone DEFAULT now() NOT NULL,
  status text NOT NULL,
  latency_ms integer,
  error_code text,
  source text NOT NULL
);

CREATE TABLE public.ops_incidents (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  service text NOT NULL,
  started_at timestamp with time zone NOT NULL,
  ended_at timestamp with time zone,
  worst_status text NOT NULL,
  last_error_code text,
  failed_checks integer DEFAULT 0 NOT NULL
);

CREATE TABLE public.ops_service_state (
  service text NOT NULL,
  status text DEFAULT 'unknown'::text NOT NULL,
  consecutive_failures integer DEFAULT 0 NOT NULL,
  consecutive_successes integer DEFAULT 0 NOT NULL,
  failure_count bigint DEFAULT 0 NOT NULL,
  last_checked_at timestamp with time zone,
  last_success_at timestamp with time zone,
  last_failure_at timestamp with time zone,
  last_error_code text,
  last_latency_ms integer,
  open_incident uuid
);

CREATE TABLE public.ops_services (
  key text NOT NULL,
  label text NOT NULL,
  mode text NOT NULL,
  enabled boolean DEFAULT true NOT NULL,
  interval_seconds integer DEFAULT 300 NOT NULL,
  timeout_ms integer DEFAULT 5000 NOT NULL,
  degraded_ms integer DEFAULT 1500 NOT NULL,
  fail_threshold integer DEFAULT 2 NOT NULL,
  recover_threshold integer DEFAULT 2 NOT NULL,
  notify boolean DEFAULT true NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_by uuid
);

CREATE TABLE public.perm_audit (
  id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  actor uuid,
  action text NOT NULL,
  subject_type text,
  subject_id uuid,
  target text,
  details jsonb,
  created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.perm_group_members (
  group_id uuid NOT NULL,
  user_id uuid NOT NULL,
  added_by uuid,
  added_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.perm_group_quadrants (
  group_id uuid NOT NULL,
  quadrant_id text NOT NULL,
  can_view boolean DEFAULT true NOT NULL,
  can_edit boolean DEFAULT false NOT NULL
);

CREATE TABLE public.perm_group_technologies (
  group_id uuid NOT NULL,
  item_id text NOT NULL,
  can_view boolean DEFAULT true NOT NULL,
  can_edit boolean DEFAULT false NOT NULL,
  expires_at timestamp with time zone
);

CREATE TABLE public.perm_groups (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  name text NOT NULL,
  description text,
  quadrant_id text,
  is_quadrant_group boolean DEFAULT false NOT NULL,
  auto_created boolean DEFAULT false NOT NULL,
  renamed_manually boolean DEFAULT false NOT NULL,
  created_by uuid,
  created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.perm_service_grants (
  subject_type text NOT NULL,
  subject_id uuid NOT NULL,
  service_key text NOT NULL,
  level text DEFAULT 'read'::text NOT NULL,
  expires_at timestamp with time zone
);

CREATE TABLE public.perm_services (
  key text NOT NULL,
  label_en text NOT NULL,
  section text NOT NULL,
  sort integer DEFAULT 0 NOT NULL
);

CREATE TABLE public.perm_user_quadrants (
  user_id uuid NOT NULL,
  quadrant_id text NOT NULL,
  can_view boolean DEFAULT true NOT NULL,
  can_edit boolean DEFAULT false NOT NULL,
  expires_at timestamp with time zone
);

CREATE TABLE public.perm_user_technologies (
  user_id uuid NOT NULL,
  item_id text NOT NULL,
  can_view boolean DEFAULT true NOT NULL,
  can_edit boolean DEFAULT false NOT NULL,
  expires_at timestamp with time zone
);

CREATE TABLE public.radar_analytics_salt (
  day date NOT NULL,
  salt text DEFAULT encode(gen_random_bytes(32), 'hex'::text) NOT NULL
);

CREATE TABLE public.radar_change_events (
  id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  actor uuid,
  item_id text NOT NULL,
  operation text NOT NULL,
  before jsonb,
  after jsonb,
  reason text,
  source text DEFAULT 'direct'::text NOT NULL,
  request_id uuid,
  publication_id uuid
);

CREATE TABLE public.radar_config (
  key text NOT NULL,
  value jsonb NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.radar_current_publication (
  id smallint DEFAULT 1 NOT NULL,
  publication_id uuid NOT NULL,
  switched_by uuid,
  switched_at timestamp with time zone DEFAULT now() NOT NULL,
  reason text
);

CREATE TABLE public.radar_event_daily (
  day date NOT NULL,
  views integer DEFAULT 0 NOT NULL,
  searches integer DEFAULT 0 NOT NULL,
  unique_visitors integer DEFAULT 0 NOT NULL,
  duplicates integer DEFAULT 0 NOT NULL,
  throttled integer DEFAULT 0 NOT NULL,
  rejected integer DEFAULT 0 NOT NULL,
  estimated boolean DEFAULT false NOT NULL,
  tech_views integer DEFAULT 0 NOT NULL
);

CREATE TABLE public.radar_event_hourly (
  hour timestamp with time zone NOT NULL,
  views integer DEFAULT 0 NOT NULL,
  searches integer DEFAULT 0 NOT NULL,
  tech_views integer DEFAULT 0 NOT NULL
);

CREATE TABLE public.radar_event_limits (
  fingerprint text NOT NULL,
  window_start timestamp with time zone NOT NULL,
  hits integer DEFAULT 0 NOT NULL
);

CREATE TABLE public.radar_event_visitors (
  day date NOT NULL,
  fingerprint text NOT NULL
);

CREATE TABLE public.radar_events (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  kind text NOT NULL,
  visitor_id text NOT NULL,
  query text,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  fingerprint text
);

CREATE TABLE public.radar_item_daily (
  day date NOT NULL,
  item_id text NOT NULL,
  views integer DEFAULT 0 NOT NULL
);

CREATE TABLE public.radar_items (
  id text NOT NULL,
  data jsonb NOT NULL,
  sort integer DEFAULT 0 NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  revision integer DEFAULT 1 NOT NULL
);

CREATE TABLE public.radar_items_public (
  id text NOT NULL,
  data jsonb NOT NULL,
  sort integer DEFAULT 0 NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.radar_publication_items (
  publication_id uuid NOT NULL,
  item_id text NOT NULL,
  name text NOT NULL,
  ring text NOT NULL,
  quadrant text NOT NULL,
  data jsonb NOT NULL
);

CREATE TABLE public.radar_publications (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  edition integer,
  title text NOT NULL,
  release_date date NOT NULL,
  status text DEFAULT 'draft'::text NOT NULL,
  changelog text DEFAULT ''::text NOT NULL,
  categories jsonb DEFAULT '[]'::jsonb NOT NULL,
  item_count integer DEFAULT 0 NOT NULL,
  checksum text DEFAULT ''::text NOT NULL,
  created_by uuid,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  published_by uuid,
  published_at timestamp with time zone,
  settings jsonb
);

CREATE TABLE public.radar_publish_policy (
  id smallint DEFAULT 1 NOT NULL,
  approved_only boolean DEFAULT false NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_by uuid
);

CREATE TABLE public.radar_replace_ops (
  idempotency_key text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  created_by uuid,
  result jsonb NOT NULL
);

CREATE TABLE public.radar_search_miss_dismissals (
  query_norm text NOT NULL,
  dismissed_by uuid NOT NULL,
  dismissed_at timestamp with time zone DEFAULT now() NOT NULL,
  reason text
);

CREATE TABLE public.radar_search_misses (
  day date NOT NULL,
  query_norm text NOT NULL,
  visitor text NOT NULL,
  hits integer DEFAULT 1 NOT NULL,
  last_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.radar_snapshots (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  created_by uuid,
  operation text NOT NULL,
  item_count integer NOT NULL,
  items jsonb NOT NULL,
  categories jsonb,
  settings jsonb
);

CREATE TABLE public.request_assignments (
  request_id uuid NOT NULL,
  stage text NOT NULL,
  reviewer_id uuid NOT NULL,
  assigned_by uuid NOT NULL,
  assigned_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.request_decisions (
  id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  request_id uuid NOT NULL,
  round integer NOT NULL,
  stage text NOT NULL,
  action text NOT NULL,
  actor_id uuid NOT NULL,
  reason text DEFAULT ''::text NOT NULL,
  details jsonb DEFAULT '{}'::jsonb NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.request_review_marks (
  request_id uuid NOT NULL,
  round integer NOT NULL,
  started_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.request_tracking_settings (
  id boolean DEFAULT true NOT NULL,
  sla_submitted integer DEFAULT 5 NOT NULL,
  sla_in_review integer DEFAULT 10 NOT NULL,
  sla_committee integer DEFAULT 10 NOT NULL,
  due_soon_days integer DEFAULT 2 NOT NULL,
  email_delivery_released boolean DEFAULT false NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_by uuid
);

CREATE TABLE public.request_update_email_sends (
  request_id uuid NOT NULL,
  stage_key text NOT NULL,
  user_id uuid NOT NULL,
  title text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  claimed_at timestamp with time zone,
  code text
);

CREATE TABLE public.review_cycle_policy (
  id bigint DEFAULT nextval('review_cycle_policy_id_seq'::regclass) NOT NULL,
  ring text NOT NULL,
  criticality text DEFAULT 'normal'::text NOT NULL,
  cycle_days integer NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_by uuid
);

CREATE TABLE public.review_events (
  id bigint DEFAULT nextval('review_events_id_seq'::regclass) NOT NULL,
  item_id text NOT NULL,
  kind text NOT NULL,
  old_date date,
  new_date date,
  reason text DEFAULT ''::text NOT NULL,
  detail jsonb DEFAULT '{}'::jsonb NOT NULL,
  actor uuid,
  created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.saved_views (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  owner_id uuid DEFAULT auth.uid() NOT NULL,
  name text NOT NULL,
  team text DEFAULT ''::text NOT NULL,
  filters jsonb DEFAULT '{}'::jsonb NOT NULL,
  shared boolean DEFAULT false NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.security_events (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  occurred_at timestamp with time zone DEFAULT now() NOT NULL,
  category text NOT NULL,
  severity text NOT NULL,
  action text NOT NULL,
  resource text DEFAULT ''::text NOT NULL,
  request_id text,
  user_id uuid,
  ip_hash text,
  source text NOT NULL,
  trust text NOT NULL,
  details text DEFAULT ''::text NOT NULL
);

CREATE TABLE public.security_events_archive (
  id uuid NOT NULL,
  occurred_at timestamp with time zone NOT NULL,
  category text NOT NULL,
  severity text NOT NULL,
  action text NOT NULL,
  resource text NOT NULL,
  request_id text,
  user_id uuid,
  ip_hash text,
  source text NOT NULL,
  trust text NOT NULL,
  details text NOT NULL,
  archived_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.security_setting_reviews (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  requested_by uuid NOT NULL,
  changes jsonb NOT NULL,
  reason text NOT NULL,
  base_version timestamp with time zone NOT NULL,
  status text DEFAULT 'pending'::text NOT NULL,
  decided_by uuid,
  decided_at timestamp with time zone,
  applied_at timestamp with time zone,
  expires_at timestamp with time zone DEFAULT (now() + '24:00:00'::interval) NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.security_viewers (
  user_id uuid NOT NULL,
  granted_by uuid,
  granted_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.team_usage (
  team_id uuid NOT NULL,
  item_id text NOT NULL,
  status text NOT NULL,
  since date DEFAULT CURRENT_DATE NOT NULL,
  note text,
  updated_by uuid,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.team_usage_events (
  id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  actor uuid,
  action text NOT NULL,
  team_id uuid,
  item_id text,
  detail jsonb DEFAULT '{}'::jsonb NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.team_webhook_queue (
  id bigint DEFAULT nextval('team_webhook_queue_id_seq'::regclass) NOT NULL,
  change_event_id bigint,
  item_id text NOT NULL,
  from_ring text,
  to_ring text NOT NULL,
  reason text,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  sent_at timestamp with time zone,
  attempts integer DEFAULT 0 NOT NULL,
  last_error text,
  event text DEFAULT 'ring_move'::text NOT NULL,
  item_snapshot jsonb,
  claimed_until timestamp with time zone,
  request_id uuid,
  summary jsonb
);

CREATE TABLE public.team_webhooks (
  id smallint DEFAULT 1 NOT NULL,
  slack_url text DEFAULT ''::text NOT NULL,
  teams_url text DEFAULT ''::text NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_by uuid
);

CREATE TABLE public.teams (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  name text NOT NULL,
  owner_user_id uuid,
  created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.tech_assessment_events (
  id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  assessment_id uuid NOT NULL,
  action text NOT NULL,
  actor_id uuid,
  payload jsonb DEFAULT '{}'::jsonb NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.tech_assessment_scores (
  assessment_id uuid NOT NULL,
  criterion_key text NOT NULL,
  score integer NOT NULL,
  note text DEFAULT ''::text NOT NULL
);

CREATE TABLE public.tech_assessments (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  item_id text NOT NULL,
  status text DEFAULT 'draft'::text NOT NULL,
  assessor_id uuid NOT NULL,
  rationale text DEFAULT ''::text NOT NULL,
  evidence_links jsonb DEFAULT '[]'::jsonb NOT NULL,
  next_review_date date,
  weighted_score numeric(4,2),
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.tech_feedback (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  item_id text NOT NULL,
  helpful boolean NOT NULL,
  reasons text[] DEFAULT '{}'::text[] NOT NULL,
  comment text,
  voter text NOT NULL,
  voter_kind text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.tech_feedback_salt (
  id boolean DEFAULT true NOT NULL,
  salt text DEFAULT encode(gen_random_bytes(32), 'hex'::text) NOT NULL
);

CREATE TABLE public.tech_feedback_settings (
  id boolean DEFAULT true NOT NULL,
  summary_delivery_released boolean DEFAULT false NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.tech_feedback_summary_runs (
  month text NOT NULL,
  ran_at timestamp with time zone DEFAULT now() NOT NULL,
  result jsonb DEFAULT '{}'::jsonb NOT NULL
);

CREATE TABLE public.technology_access_state (
  item_id text NOT NULL,
  creator_id uuid,
  owner_id uuid,
  created_on date,
  assigned_by uuid,
  assigned_at timestamp with time zone
);

CREATE TABLE public.technology_cybersecurity_grants (
  user_id uuid NOT NULL,
  granted_by uuid NOT NULL,
  granted_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.technology_requests (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  user_id uuid NOT NULL,
  kind text NOT NULL,
  item_id text,
  payload jsonb NOT NULL,
  status text DEFAULT 'pending'::text NOT NULL,
  conversation jsonb DEFAULT '[]'::jsonb NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  stage text DEFAULT 'triage'::text NOT NULL,
  financial_required boolean DEFAULT false NOT NULL,
  revision integer DEFAULT 1 NOT NULL,
  round integer DEFAULT 1 NOT NULL,
  stage_due_at timestamp with time zone,
  decided_at timestamp with time zone,
  published_at timestamp with time zone,
  published_by uuid,
  board_required boolean,
  committee_outcome text
);

CREATE TABLE public.technology_review_receipts (
  id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  item_id text NOT NULL,
  actor uuid NOT NULL,
  completed_on date NOT NULL,
  transaction_id bigint NOT NULL
);

CREATE TABLE public.technology_stewardship (
  item_id text NOT NULL,
  owner_user_id uuid,
  owner_team text DEFAULT ''::text NOT NULL,
  criticality text DEFAULT 'normal'::text NOT NULL,
  next_review date,
  last_reviewed date,
  plan_kind text DEFAULT 'none'::text NOT NULL,
  replacement_id text,
  migration_milestone text DEFAULT ''::text NOT NULL,
  sunset_date date,
  dependencies text[] DEFAULT '{}'::text[] NOT NULL,
  adr_links text[] DEFAULT '{}'::text[] NOT NULL,
  revision integer DEFAULT 1 NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_by uuid,
  relations jsonb DEFAULT '[]'::jsonb NOT NULL
);

CREATE TABLE public.user_follows (
  user_id uuid NOT NULL,
  item_ids text[] DEFAULT '{}'::text[] NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.user_roles (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  user_id uuid NOT NULL,
  role app_role NOT NULL
);

CREATE TABLE public.webhook_channels (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  name text NOT NULL,
  kind text NOT NULL,
  url text NOT NULL,
  events text[] DEFAULT '{ring_move}'::text[] NOT NULL,
  enabled boolean DEFAULT true NOT NULL,
  tested_at timestamp with time zone,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_by uuid,
  url_secret text,
  test_status text DEFAULT 'untested'::text NOT NULL,
  last_test_at timestamp with time zone
);

CREATE TABLE public.webhook_deliveries (
  queue_id bigint NOT NULL,
  channel_id uuid NOT NULL,
  status text NOT NULL,
  attempts integer DEFAULT 0 NOT NULL,
  last_error text,
  sent_at timestamp with time zone,
  next_attempt_at timestamp with time zone
);

CREATE OR REPLACE FUNCTION public.active_admin_ids()
 RETURNS uuid[]
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT coalesce(array_agg(ur.user_id), '{}') FROM public.user_roles ur JOIN auth.users u ON u.id = ur.user_id
  WHERE ur.role = 'admin' AND (u.banned_until IS NULL OR u.banned_until <= now())
$function$
;

CREATE OR REPLACE FUNCTION public.admin_activity_immutable()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('app.audit_prune', true) = 'on'
     AND OLD.created_at < now() - interval '730 days' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'audit log is append-only' USING ERRCODE = '42501';
END $function$
;

CREATE OR REPLACE FUNCTION public.admin_activity_no_truncate()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$ BEGIN RAISE EXCEPTION 'audit log is append-only' USING ERRCODE = '42501'; END $function$
;

CREATE OR REPLACE FUNCTION public.admin_auth_events(_limit integer DEFAULT 200)
 RETURNS TABLE(created_at timestamp with time zone, email text, action text, source text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'admins only' USING ERRCODE = '42501'; END IF;
  BEGIN
    RETURN QUERY SELECT a.created_at, a.payload->>'actor_username', a.payload->>'action', 'auth_audit'::text
      FROM auth.audit_log_entries a
      WHERE a.payload->>'action' IN ('login','logout','user_signedup','user_deleted','token_revoked')
      ORDER BY a.created_at DESC LIMIT least(greatest(_limit, 1), 1000);
    IF FOUND THEN RETURN; END IF;
  EXCEPTION WHEN insufficient_privilege OR undefined_table THEN NULL;
  END;
  RETURN QUERY SELECT u.last_sign_in_at, u.email::text, 'last_sign_in'::text, 'auth_users'::text
    FROM auth.users u WHERE u.last_sign_in_at IS NOT NULL
    ORDER BY u.last_sign_in_at DESC LIMIT least(greatest(_limit, 1), 1000);
END $function$
;

CREATE OR REPLACE FUNCTION public.admin_change_queue(_status text DEFAULT 'pending'::text, _limit integer DEFAULT 50)
 RETURNS TABLE(id uuid, created_at timestamp with time zone, actor uuid, email text, action text, target text, details text, outcome text, trusted boolean, verdict text, reviewer_email text, review_note text, reviewed_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  RETURN QUERY
  SELECT a.id, a.created_at, a.user_id, a.email, a.action, a.target, a.details, a.outcome, a.trusted,
         r.verdict, (SELECT u.email::text FROM auth.users u WHERE u.id = r.reviewer), r.note, r.created_at
  FROM admin_activity a LEFT JOIN admin_change_reviews r ON r.activity_id = a.id
  WHERE a.action NOT LIKE 'radar_items.%' AND a.action NOT LIKE 'radar_config.%'
    AND a.action <> 'admin_change.review' AND a.action NOT LIKE 'sign%'
    AND (_status = 'all' OR (_status = 'pending' AND r.activity_id IS NULL)
         OR (_status = 'reviewed' AND r.activity_id IS NOT NULL))
  ORDER BY a.created_at DESC LIMIT least(greatest(_limit,1),200);
END $function$
;

CREATE OR REPLACE FUNCTION public.admin_change_review(_activity_id uuid, _verdict text, _note text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _actor uuid; _action text;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF _verdict NOT IN ('approved','flagged') THEN RAISE EXCEPTION 'invalid verdict'; END IF;
  IF _verdict = 'flagged' AND coalesce(btrim(_note),'') = '' THEN RAISE EXCEPTION 'a note is required when flagging'; END IF;
  SELECT user_id, action INTO _actor, _action FROM admin_activity WHERE id = _activity_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'change not found'; END IF;
  IF _actor = auth.uid() THEN RAISE EXCEPTION 'you cannot review your own change' USING ERRCODE = '42501'; END IF;
  INSERT INTO admin_change_reviews(activity_id, reviewer, verdict, note)
  VALUES (_activity_id, auth.uid(), _verdict, nullif(btrim(_note),''));
  INSERT INTO admin_activity(user_id, email, action, target, details, source, outcome)
  VALUES (auth.uid(), (SELECT email FROM auth.users WHERE id = auth.uid()), 'admin_change.review',
          left(_action, 150) || ':' || _activity_id, left(_verdict || coalesce(': ' || _note, ''), 500), 'server', 'success');
EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'this change was already reviewed';
END $function$
;

CREATE OR REPLACE FUNCTION public.admin_list_users(_search text DEFAULT ''::text, _role text DEFAULT ''::text, _limit integer DEFAULT 25, _offset integer DEFAULT 0)
 RETURNS TABLE(user_id uuid, email text, role text, created_at timestamp with time zone, last_sign_in_at timestamp with time zone, suspended boolean, total_count bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare _q text := '%' || replace(replace(replace(coalesce(_search,''), '\', '\\'), '%', '\%'), '_', '\_') || '%';
begin
  if auth.uid() is null or not public.has_role(auth.uid(), 'admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select u.id, u.email::text, coalesce(r.role::text, 'viewer'), u.created_at, u.last_sign_in_at,
         (u.banned_until is not null and u.banned_until > now()), count(*) over ()
  from auth.users u left join public.user_roles r on r.user_id = u.id
  where coalesce(u.email, '') ilike _q
    and (coalesce(_role, '') = '' or coalesce(r.role::text, 'viewer') = _role)
  order by u.created_at desc, u.id
  limit greatest(1, least(coalesce(_limit, 25), 100)) offset greatest(0, coalesce(_offset, 0));
end $function$
;

CREATE OR REPLACE FUNCTION public.ai_begin(_user uuid, _kind text, _key text, _input_chars integer)
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$ SELECT public.ai_begin(_user, _kind, _key, _input_chars, NULL::text) $function$
;

CREATE OR REPLACE FUNCTION public.ai_begin(_user uuid, _kind text, _key text, _input_chars integer, _model text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _result jsonb; _until timestamptz;
BEGIN
 IF NOT public.feature_enabled('ai') THEN RETURN jsonb_build_object('ok',false,'code','feature_disabled','retry_after',0); END IF;
 PERFORM pg_advisory_xact_lock(hashtext('ai_security:' || _user::text));
 IF _user IS NULL OR NOT EXISTS(SELECT 1 FROM auth.users u JOIN public.user_roles r ON r.user_id=u.id WHERE u.id=_user AND (u.banned_until IS NULL OR u.banned_until <= now()) AND (u.email_confirmed_at IS NOT NULL OR u.phone_confirmed_at IS NOT NULL)) THEN
  IF _user IS NOT NULL THEN RETURN public.ai_security_record(_user,'account_required'); END IF;
  RETURN jsonb_build_object('ok',false,'code','account_required','retry_after',0);
 END IF;
 SELECT blocked_until INTO _until FROM ai_account_blocks WHERE user_id=_user;
 IF _until > now() THEN RETURN jsonb_build_object('ok',false,'code','temporarily_blocked','retry_after',ceil(extract(epoch FROM _until-now()))); END IF;
 IF _kind IS NULL OR _kind NOT IN ('assistant','classify') OR _input_chars IS NULL OR _input_chars < 0 THEN RETURN jsonb_build_object('ok',false,'code','bad_request','retry_after',0); END IF;
 _result := public.ai_begin_budget_core(_user,_kind,_key,_input_chars,_model);
 IF _result->>'code' IN ('rate_limited','busy') THEN
  IF public.ai_security_record(_user,_result->>'code')->>'code'='temporarily_blocked' THEN RETURN jsonb_build_object('ok',false,'code','temporarily_blocked','retry_after',900); END IF;
 END IF;
 RETURN _result;
END $function$
;

CREATE OR REPLACE FUNCTION public.ai_begin_attributed(_user uuid, _kind text, _key text, _input_chars integer, _model text, _provider text, _scheduled boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE r jsonb; p public.ai_price_versions; m text; BEGIN
 IF _provider IS NULL OR _provider NOT IN ('groq','openrouter','openai','mistral','deepseek','together','ai_gateway') OR _scheduled IS NULL THEN RETURN jsonb_build_object('ok',false,'code','bad_request','retry_after',0); END IF;
 PERFORM pg_advisory_xact_lock(hashtext('ai_begin'));
 m:=nullif(btrim(_model),''); IF m IS NULL THEN SELECT model INTO m FROM public.ai_provider_settings WHERE id=1; END IF;
 SELECT * INTO p FROM public.ai_price_versions WHERE model=m AND effective_at<=now() ORDER BY effective_at DESC LIMIT 1;
 IF FOUND THEN INSERT INTO public.ai_model_prices(model,input_usd_per_mtok,output_usd_per_mtok,updated_by) VALUES(m,p.input_usd_per_mtok,p.output_usd_per_mtok,p.created_by) ON CONFLICT(model) DO UPDATE SET input_usd_per_mtok=excluded.input_usd_per_mtok,output_usd_per_mtok=excluded.output_usd_per_mtok,updated_at=now(),updated_by=excluded.updated_by; END IF;
 IF _scheduled THEN r:=public.ai_begin_scheduled(_key,_input_chars,m); ELSE r:=public.ai_begin(_user,_kind,_key,_input_chars,m); END IF;
 IF r->>'ok'='true' THEN UPDATE public.ai_usage SET provider=_provider,cost_basis='unknown',price_version_id=p.id WHERE id=(r->>'id')::uuid; END IF;
 RETURN r;
END $function$
;

CREATE OR REPLACE FUNCTION public.ai_begin_budget_core(_user uuid, _kind text, _key text, _input_chars integer)
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$ SELECT public.ai_begin_budget_core(_user, _kind, _key, _input_chars, NULL::text) $function$
;

CREATE OR REPLACE FUNCTION public.ai_begin_budget_core(_user uuid, _kind text, _key text, _input_chars integer, _model text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE s public.ai_budget_settings; _now timestamptz := now(); _day timestamptz := date_trunc('day', now()); _month timestamptz := date_trunc('month', now());
  _code text; _retry int := 0; _id uuid; _n int; _staff boolean; _pin numeric; _pout numeric; _hold numeric := 0; _m text;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('ai_begin'));
  SELECT * INTO s FROM public.ai_budget_settings WHERE id = 1;
  SELECT EXISTS (SELECT 1 FROM public.user_roles r JOIN auth.users u ON u.id=r.user_id
    WHERE r.user_id=_user AND r.role::text IN ('admin','editor')
      AND (u.banned_until IS NULL OR u.banned_until <= _now)
      AND (u.email_confirmed_at IS NOT NULL OR u.phone_confirmed_at IS NOT NULL)) INTO _staff;
  UPDATE public.ai_usage SET status = 'timeout', finished_at = _now, error_code = 'abandoned', cost_hold_usd = 0
    WHERE status = 'running' AND started_at < _now - make_interval(secs => s.timeout_ms / 1000.0 + 30);
  _m := nullif(btrim(coalesce(_model, '')), '');
  IF _m IS NULL THEN SELECT nullif(btrim(ps.model), '') INTO _m FROM public.ai_provider_settings ps WHERE ps.id = 1; END IF;
  SELECT p.input_usd_per_mtok, p.output_usd_per_mtok INTO _pin, _pout FROM public.ai_model_prices p WHERE p.model = _m;
  _hold := public.ai_hold_cost(_input_chars, 1, s.max_output_tokens, _pin, _pout);
  IF _key IS NULL OR length(_key) NOT BETWEEN 8 AND 80 OR (_m IS NOT NULL AND length(_m) > 200) THEN _code := 'bad_request';
  ELSIF EXISTS (SELECT 1 FROM public.ai_usage WHERE user_id = _user AND request_key = _key) THEN _code := 'duplicate';
  ELSIF _input_chars > s.max_input_chars THEN _code := 'too_long';
  ELSIF s.breaker_open_until IS NOT NULL AND s.breaker_open_until > _now THEN _code := 'provider_unavailable'; _retry := ceil(extract(epoch FROM s.breaker_open_until - _now));
  ELSIF (SELECT count(*) FROM public.ai_usage WHERE user_id = _user AND status = 'running') >= s.user_concurrent THEN _code := 'busy'; _retry := 5;
  ELSIF (SELECT count(*) FROM public.ai_usage WHERE status = 'running') >= s.org_concurrent THEN _code := 'busy'; _retry := 5;
  ELSIF NOT _staff AND (SELECT count(*) FROM public.ai_usage WHERE user_id = _user AND started_at > _now - interval '1 minute') >= s.user_per_minute THEN _code := 'rate_limited'; _retry := 60;
  ELSIF NOT _staff AND (SELECT count(*) FROM public.ai_usage WHERE user_id = _user AND started_at >= _day) >= s.user_daily THEN _code := 'user_daily_quota'; _retry := ceil(extract(epoch FROM _day + interval '1 day' - _now));
  ELSIF NOT _staff AND (SELECT count(*) FROM public.ai_usage WHERE user_id = _user AND started_at >= _month) >= s.user_monthly THEN _code := 'user_monthly_quota'; _retry := ceil(extract(epoch FROM _month + interval '1 month' - _now));
  ELSIF (SELECT count(*) FROM public.ai_usage WHERE started_at >= _day) >= s.org_daily THEN _code := 'org_daily_quota'; _retry := ceil(extract(epoch FROM _day + interval '1 day' - _now));
  ELSIF (SELECT count(*) FROM public.ai_usage WHERE started_at >= _month) >= s.org_monthly THEN _code := 'org_monthly_quota'; _retry := ceil(extract(epoch FROM _month + interval '1 month' - _now));
  ELSIF s.org_monthly_usd > 0 AND (_pin IS NULL OR _pout IS NULL) THEN _code := 'model_unpriced';
  ELSIF s.org_monthly_usd > 0 AND (public.ai_committed_spend(NULL) >= s.org_monthly_usd OR public.ai_committed_spend(NULL) + _hold > s.org_monthly_usd) THEN _code := 'org_spend_limit'; _retry := ceil(extract(epoch FROM _month + interval '1 month' - _now));
  END IF;
  IF _code IS NOT NULL THEN
    INSERT INTO public.ai_usage_blocked(day, code, hits) VALUES (_now::date, _code, 1) ON CONFLICT (day, code) DO UPDATE SET hits = ai_usage_blocked.hits + 1;
    IF _code = 'model_unpriced' THEN
      RETURN jsonb_build_object('ok', false, 'code', _code, 'retry_after', 0, 'model', coalesce(_m, 'unknown'));
    END IF;
    RETURN jsonb_build_object('ok', false, 'code', _code, 'retry_after', _retry);
  END IF;
  INSERT INTO public.ai_usage(user_id, kind, request_key, input_chars, cost_hold_usd, price_in_per_mtok, price_out_per_mtok, model)
    VALUES (_user, _kind, _key, _input_chars, _hold, _pin, _pout, _m) RETURNING id INTO _id;
  SELECT count(*) INTO _n FROM public.ai_usage WHERE user_id = _user AND started_at >= _day;
  RETURN jsonb_build_object('ok', true, 'id', _id, 'max_output_tokens', s.max_output_tokens, 'timeout_ms', s.timeout_ms,
    'log_prompts', s.log_prompts, 'remaining_today', CASE WHEN _staff THEN -1 ELSE s.user_daily - _n END, 'hold_usd', _hold,
    'model', _m, 'priced', _pin IS NOT NULL AND _pout IS NOT NULL);
END $function$
;

CREATE OR REPLACE FUNCTION public.ai_begin_scheduled(_key text, _input_chars integer)
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$ SELECT public.ai_begin_scheduled(_key, _input_chars, NULL::text) $function$
;

CREATE OR REPLACE FUNCTION public.ai_begin_scheduled(_key text, _input_chars integer, _model text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
 IF _key LIKE 'cron-trends-%' THEN
  IF _key IS DISTINCT FROM 'cron-trends-en-'||date_trunc('week',now() AT TIME ZONE 'UTC')::date::text OR _input_chars IS NULL OR _input_chars<0 OR _input_chars>200000 THEN RETURN jsonb_build_object('ok',false,'code','bad_request','retry_after',0); END IF;
  IF NOT public.feature_enabled('ai') OR NOT public.feature_enabled('trends') OR NOT public.feature_enabled('ai_trends') OR NOT EXISTS(SELECT 1 FROM public.ai_trends_state WHERE id=1 AND weekly_enabled AND paused IS NULL AND last_request=_key AND lease_token IS NOT NULL AND lease_until>now()) THEN RETURN jsonb_build_object('ok',false,'code','bad_request','retry_after',0); END IF;
  RETURN public.ai_begin_budget_core('00000000-0000-0000-0000-000000000000','assistant',_key,_input_chars,_model);
 END IF;
 RETURN public.ai_begin_scheduled_before_trends(_key,_input_chars,_model);
END $function$
;

CREATE OR REPLACE FUNCTION public.ai_begin_scheduled_before_trends(_key text, _input_chars integer, _model text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
 IF NOT public.feature_enabled('ai') THEN RETURN jsonb_build_object('ok',false,'code','feature_disabled','retry_after',0); END IF;
 IF _key IS NULL OR _key !~ '^cron-[cr]-(ar|en)-[0-9]{4}-[0-9]{2}$'
    OR right(_key, 7) <> to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM')
    OR _input_chars IS NULL OR _input_chars < 0 OR _input_chars > 200000 THEN
  RETURN jsonb_build_object('ok',false,'code','bad_request','retry_after',0);
 END IF;
 RETURN public.ai_begin_budget_core('00000000-0000-0000-0000-000000000000','assistant',_key,_input_chars,_model);
END $function$
;

CREATE OR REPLACE FUNCTION public.ai_committed_spend(_exclude uuid)
 RETURNS numeric
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$ SELECT
  coalesce((SELECT sum(cost_usd) FROM public.ai_usage WHERE status <> 'running' AND started_at >= date_trunc('month', now())), 0)
  + coalesce((SELECT sum(cost_hold_usd) FROM public.ai_usage WHERE status = 'running' AND id IS DISTINCT FROM _exclude), 0) $function$
;

CREATE OR REPLACE FUNCTION public.ai_cost_report(_from timestamp with time zone, _to timestamp with time zone, _provider text DEFAULT NULL::text, _model text DEFAULT NULL::text, _user uuid DEFAULT NULL::uuid, _status text DEFAULT NULL::text, _grain text DEFAULT 'day'::text, _limit integer DEFAULT 50, _offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE r jsonb; BEGIN
 PERFORM public.ai_cost_require();
 IF _from IS NULL OR _to IS NULL OR _to<=_from OR _to-_from>interval '366 days' OR _grain IS NULL OR _grain NOT IN ('day','week','month') OR _limit IS NULL OR _limit NOT BETWEEN 1 AND 100 OR _offset IS NULL OR _offset NOT BETWEEN 0 AND 10000 OR length(_provider)>40 OR length(_model)>200 OR (_status IS NOT NULL AND _status NOT IN ('running','ok','error','timeout','cancelled')) THEN RAISE EXCEPTION 'Invalid report filters' USING ERRCODE='22023'; END IF;
 WITH filtered AS MATERIALIZED(SELECT id,provider,model,user_id,kind,started_at,finished_at,status,tokens_in,tokens_out,tokens_estimated,cost_usd,cost_basis,cost_hold_usd,latency_ms,provider_request_ids,call_count,price_version_id FROM public.ai_usage WHERE started_at>=_from AND started_at<_to AND (_provider IS NULL OR coalesce(provider,'unknown')=_provider) AND (_model IS NULL OR coalesce(model,'unknown')=_model) AND (_user IS NULL OR user_id=_user) AND (_status IS NULL OR status=_status)),
 groups AS(SELECT 'provider' AS dimension,coalesce(provider,'unknown') AS label,count(*) AS requests,coalesce(sum(tokens_in),0) AS input_tokens,coalesce(sum(tokens_out),0) AS output_tokens,sum(cost_usd) FILTER(WHERE status<>'running' AND cost_basis='actual') AS actual_usd,sum(cost_usd) FILTER(WHERE status<>'running' AND cost_basis='estimated') AS estimated_usd,sum(cost_usd) FILTER(WHERE status<>'running' AND cost_basis='legacy') AS legacy_usd,count(*) FILTER(WHERE status<>'running' AND cost_usd IS NULL) AS unknown_requests FROM filtered GROUP BY provider
 UNION ALL SELECT 'model',coalesce(model,'unknown'),count(*),coalesce(sum(tokens_in),0),coalesce(sum(tokens_out),0),sum(cost_usd) FILTER(WHERE status<>'running' AND cost_basis='actual'),sum(cost_usd) FILTER(WHERE status<>'running' AND cost_basis='estimated'),sum(cost_usd) FILTER(WHERE status<>'running' AND cost_basis='legacy'),count(*) FILTER(WHERE status<>'running' AND cost_usd IS NULL) FROM filtered GROUP BY model),
 trend AS(SELECT date_trunc(_grain,started_at AT TIME ZONE 'UTC') AS bucket,count(*) AS requests,sum(cost_usd) FILTER(WHERE status<>'running' AND cost_basis='actual') AS actual_usd,sum(cost_usd) FILTER(WHERE status<>'running' AND cost_basis='estimated') AS estimated_usd,sum(cost_usd) FILTER(WHERE status<>'running' AND cost_basis='legacy') AS legacy_usd,count(*) FILTER(WHERE status<>'running' AND cost_usd IS NULL) AS unknown_requests FROM filtered GROUP BY 1)
 SELECT jsonb_build_object(
 'summary',(SELECT jsonb_build_object('requests',count(*),'success',count(*) FILTER(WHERE status='ok'),'failed',count(*) FILTER(WHERE status IN ('error','timeout','cancelled')),'running',count(*) FILTER(WHERE status='running'),'actual_usd',sum(cost_usd) FILTER(WHERE status<>'running' AND cost_basis='actual'),'estimated_usd',sum(cost_usd) FILTER(WHERE status<>'running' AND cost_basis='estimated'),'legacy_usd',sum(cost_usd) FILTER(WHERE status<>'running' AND cost_basis='legacy'),'unknown_requests',count(*) FILTER(WHERE status<>'running' AND cost_usd IS NULL),'known_requests',count(*) FILTER(WHERE status<>'running' AND cost_usd IS NOT NULL),'average_known_usd',avg(cost_usd) FILTER(WHERE status<>'running' AND cost_usd IS NOT NULL),'input_tokens',coalesce(sum(tokens_in),0),'output_tokens',coalesce(sum(tokens_out),0),'estimated_token_requests',count(*) FILTER(WHERE tokens_estimated),'provider_calls',sum(call_count),'pending_usd',coalesce(sum(cost_hold_usd) FILTER(WHERE status='running'),0)) FROM filtered),
 'groups',coalesce((SELECT jsonb_agg(to_jsonb(g)) FROM(SELECT * FROM groups ORDER BY dimension,coalesce(actual_usd,0)+coalesce(estimated_usd,0)+coalesce(legacy_usd,0) DESC,label LIMIT 400) g),'[]'::jsonb),
 'groups_truncated',(SELECT count(*)>400 FROM groups),
 'trend',coalesce((SELECT jsonb_agg(to_jsonb(t) ORDER BY bucket) FROM trend t),'[]'::jsonb),
 'rows',coalesce((SELECT jsonb_agg(to_jsonb(q)) FROM(SELECT * FROM filtered ORDER BY started_at DESC,id DESC LIMIT _limit OFFSET _offset) q),'[]'::jsonb),
 'budget',(SELECT jsonb_build_object('limit_usd',s.org_monthly_usd,'daily_limit',s.org_daily,'monthly_limit',s.org_monthly,'thresholds',s.warning_thresholds,'committed_usd',public.ai_committed_spend(NULL),'settled_usd',(SELECT coalesce(sum(cost_usd),0) FROM public.ai_usage WHERE status<>'running' AND started_at>=date_trunc('month',now())),'pending_usd',(SELECT coalesce(sum(cost_hold_usd),0) FROM public.ai_usage WHERE status='running'),'unknown_requests',(SELECT count(*) FROM public.ai_usage WHERE status<>'running' AND started_at>=date_trunc('month',now()) AND cost_usd IS NULL),'daily_requests',(SELECT count(*) FROM public.ai_usage WHERE started_at>=date_trunc('day',now())),'monthly_requests',(SELECT count(*) FROM public.ai_usage WHERE started_at>=date_trunc('month',now()))) FROM public.ai_budget_settings s WHERE id=1)
 ) INTO r;
 RETURN r;
END $function$
;

CREATE OR REPLACE FUNCTION public.ai_cost_require()
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$ BEGIN
 IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'Admins only' USING ERRCODE='42501'; END IF;
 IF NOT public.feature_enabled('ai') THEN RAISE EXCEPTION 'feature_disabled' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.ai_budget_settings WHERE id=1) THEN RAISE EXCEPTION 'AI budget configuration unavailable' USING ERRCODE='55000'; END IF;
END $function$
;

CREATE OR REPLACE FUNCTION public.ai_cost_thresholds_set(_thresholds integer[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$ BEGIN
 PERFORM public.ai_cost_require();
 IF _thresholds IS NULL OR cardinality(_thresholds) NOT BETWEEN 1 AND 5 OR EXISTS(SELECT 1 FROM unnest(_thresholds) t WHERE t IS NULL OR t NOT BETWEEN 1 AND 100) OR cardinality(_thresholds)<>(SELECT count(DISTINCT t) FROM unnest(_thresholds) t) THEN RAISE EXCEPTION 'Invalid thresholds' USING ERRCODE='22023'; END IF;
 UPDATE public.ai_budget_settings SET warning_thresholds=ARRAY(SELECT t FROM unnest(_thresholds) t ORDER BY t) WHERE id=1;
 PERFORM public.audit_record(auth.uid(),'ai.warning_thresholds_updated','ai_budget','success',array_to_string(_thresholds,','));
END $function$
;

CREATE OR REPLACE FUNCTION public.ai_finish(_id uuid, _status text, _latency integer, _output_chars integer, _tokens_in integer, _tokens_out integer, _cost numeric, _error text)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$ SELECT public.ai_finish(_id, _status, _latency, _output_chars, _tokens_in, _tokens_out, _cost, _error, false) $function$
;

CREATE OR REPLACE FUNCTION public.ai_finish(_id uuid, _status text, _latency integer, _output_chars integer, _tokens_in integer, _tokens_out integer, _cost numeric, _error text, _estimated boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE s public.ai_budget_settings; _provider_fail boolean := _status IN ('error','timeout') AND coalesce(_error, '') NOT IN ('client_cancelled');
BEGIN
  UPDATE ai_usage SET status = _status, finished_at = now(), latency_ms = _latency, output_chars = _output_chars,
    tokens_in = coalesce(_tokens_in, ceil(greatest(input_chars, 0) / 4.0)::int),
    tokens_out = coalesce(_tokens_out, ceil(greatest(coalesce(_output_chars, 0), 0) / 4.0)::int),
    tokens_estimated = coalesce(_estimated, false) OR _tokens_in IS NULL OR _tokens_out IS NULL,
    cost_usd = CASE WHEN _cost IS NOT NULL AND _cost >= 0 THEN _cost
      WHEN price_in_per_mtok IS NOT NULL AND price_out_per_mtok IS NOT NULL THEN round((
        coalesce(_tokens_in, ceil(greatest(input_chars, 0) / 4.0)::int) * price_in_per_mtok
        + coalesce(_tokens_out, ceil(greatest(coalesce(_output_chars, 0), 0) / 4.0)::int) * price_out_per_mtok) / 1000000.0, 6)
      ELSE NULL END,
    cost_hold_usd = 0, error_code = left(_error, 400)
    WHERE id = _id AND status = 'running';
  SELECT * INTO s FROM ai_budget_settings WHERE id = 1 FOR UPDATE;
  IF _status = 'ok' THEN
    UPDATE ai_budget_settings SET consecutive_failures = 0, breaker_open_until = NULL WHERE id = 1;
  ELSIF _provider_fail THEN
    UPDATE ai_budget_settings SET consecutive_failures = consecutive_failures + 1,
      breaker_open_until = CASE WHEN consecutive_failures + 1 >= s.breaker_failures THEN now() + make_interval(secs => s.breaker_cooldown_s) ELSE breaker_open_until END
      WHERE id = 1;
  END IF;
END $function$
;

CREATE OR REPLACE FUNCTION public.ai_finish_observed(_id uuid, _status text, _latency integer, _output_chars integer, _tokens_in integer, _tokens_out integer, _cost numeric, _error text, _estimated boolean, _request_ids text[], _calls integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE u public.ai_usage; BEGIN
 IF _status IS NULL OR _status NOT IN ('ok','error','timeout','cancelled') OR _latency IS NULL OR _latency<0 OR _output_chars IS NULL OR _output_chars<0 OR _tokens_in<0 OR _tokens_out<0 OR (_cost IS NOT NULL AND (_cost<0 OR _cost::text IN ('NaN','Infinity','-Infinity'))) OR _calls IS NULL OR _calls NOT BETWEEN 0 AND 1000 OR cardinality(coalesce(_request_ids,'{}'))>1000 OR EXISTS(SELECT 1 FROM unnest(coalesce(_request_ids,'{}')) x WHERE x IS NULL OR x !~ '^[A-Za-z0-9_.:-]{1,200}$') THEN RAISE EXCEPTION 'Invalid usage metadata' USING ERRCODE='22023'; END IF;
 SELECT * INTO u FROM public.ai_usage WHERE id=_id AND status='running' FOR UPDATE;
 IF NOT FOUND THEN RETURN; END IF;
 PERFORM public.ai_finish(_id,_status,_latency,_output_chars,_tokens_in,_tokens_out,_cost,_error,_estimated);
 UPDATE public.ai_usage SET cost_basis=CASE WHEN cost_usd IS NULL THEN 'unknown' WHEN _cost IS NOT NULL THEN 'actual' ELSE 'estimated' END,provider_request_ids=coalesce(_request_ids,'{}'),call_count=_calls WHERE id=_id;
END $function$
;

CREATE OR REPLACE FUNCTION public.ai_hold_cost(_input_chars integer, _calls integer, _max_out integer, _pin numeric, _pout numeric)
 RETURNS numeric
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$ SELECT CASE WHEN _pin IS NULL OR _pout IS NULL THEN 0::numeric ELSE round(
  (ceil(greatest(coalesce(_input_chars,0),0) / 3.0) * _pin + greatest(coalesce(_calls,1),1)::numeric * greatest(coalesce(_max_out,0),0) * _pout) / 1000000.0, 6) END $function$
;

CREATE OR REPLACE FUNCTION public.ai_hold_raise(_id uuid, _input_chars integer, _calls integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE s public.ai_budget_settings; u public.ai_usage; _hold numeric;
BEGIN
  IF _calls IS NULL OR _calls < 1 OR _calls > 1000 OR _input_chars IS NULL OR _input_chars < 0 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'bad_request', 'retry_after', 0);
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('ai_begin'));
  SELECT * INTO s FROM public.ai_budget_settings WHERE id = 1;
  SELECT * INTO u FROM public.ai_usage WHERE id = _id AND status = 'running' FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'code', 'bad_request', 'retry_after', 0); END IF;
  IF s.org_monthly_usd > 0 AND (u.price_in_per_mtok IS NULL OR u.price_out_per_mtok IS NULL) THEN
    INSERT INTO public.ai_usage_blocked(day, code, hits) VALUES (now()::date, 'model_unpriced', 1) ON CONFLICT (day, code) DO UPDATE SET hits = ai_usage_blocked.hits + 1;
    RETURN jsonb_build_object('ok', false, 'code', 'model_unpriced', 'retry_after', 0, 'model', coalesce(u.model, 'unknown'));
  END IF;
  _hold := greatest(u.cost_hold_usd, public.ai_hold_cost(_input_chars, _calls, s.max_output_tokens, u.price_in_per_mtok, u.price_out_per_mtok));
  IF _hold > u.cost_hold_usd AND s.org_monthly_usd > 0 AND public.ai_committed_spend(_id) + _hold > s.org_monthly_usd THEN
    INSERT INTO public.ai_usage_blocked(day, code, hits) VALUES (now()::date, 'org_spend_limit', 1) ON CONFLICT (day, code) DO UPDATE SET hits = ai_usage_blocked.hits + 1;
    RETURN jsonb_build_object('ok', false, 'code', 'org_spend_limit', 'retry_after', ceil(extract(epoch FROM date_trunc('month', now()) + interval '1 month' - now())));
  END IF;
  UPDATE public.ai_usage SET cost_hold_usd = _hold WHERE id = _id;
  RETURN jsonb_build_object('ok', true, 'hold_usd', _hold);
END $function$
;

CREATE OR REPLACE FUNCTION public.ai_price_save(_model text, _input numeric, _output numeric, _effective timestamp with time zone, _reason text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v uuid; BEGIN
 PERFORM public.ai_cost_require();
 IF _model IS NULL OR length(btrim(_model)) NOT BETWEEN 1 AND 200 OR _input IS NULL OR _output IS NULL OR _input NOT BETWEEN 0 AND 1000 OR _output NOT BETWEEN 0 AND 1000 OR _effective IS NULL OR _effective < transaction_timestamp()-interval '1 minute' OR _effective > now()+interval '366 days' OR _reason IS NULL OR length(btrim(_reason)) NOT BETWEEN 5 AND 1000 THEN RAISE EXCEPTION 'Invalid pricing' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('ai_begin'));
 INSERT INTO public.ai_price_versions(model,input_usd_per_mtok,output_usd_per_mtok,effective_at,created_by,reason) VALUES(btrim(_model),_input,_output,_effective,auth.uid(),btrim(_reason)) RETURNING id INTO v;
 IF _effective <= now() THEN INSERT INTO public.ai_model_prices(model,input_usd_per_mtok,output_usd_per_mtok,updated_by) VALUES(btrim(_model),_input,_output,auth.uid()) ON CONFLICT(model) DO UPDATE SET input_usd_per_mtok=excluded.input_usd_per_mtok,output_usd_per_mtok=excluded.output_usd_per_mtok,updated_at=now(),updated_by=excluded.updated_by; END IF;
 PERFORM public.audit_record(auth.uid(),'ai.price_updated',btrim(_model),'success','version='||v::text);
 RETURN v;
END $function$
;

CREATE OR REPLACE FUNCTION public.ai_price_version_locked()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$ BEGIN RAISE EXCEPTION 'Pricing history is immutable' USING ERRCODE='42501'; END $function$
;

CREATE OR REPLACE FUNCTION public.ai_prices_list()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$ BEGIN
 PERFORM public.ai_cost_require();
 RETURN jsonb_build_object('versions',coalesce((SELECT jsonb_agg(to_jsonb(v)) FROM(SELECT * FROM public.ai_price_versions ORDER BY created_at DESC LIMIT 200) v),'[]'::jsonb),'current',coalesce((SELECT jsonb_agg(to_jsonb(p)) FROM(SELECT * FROM public.ai_model_prices ORDER BY model LIMIT 200) p),'[]'::jsonb));
END $function$
;

CREATE OR REPLACE FUNCTION public.ai_release_block(_user uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
 IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('ai_security:' || _user::text));
 UPDATE ai_account_blocks SET blocked_until=now(),updated_at=now() WHERE user_id=_user;
 UPDATE ai_block_history SET released_at=now(), released_by=auth.uid() WHERE user_id=_user AND released_at IS NULL AND expires_at > now();
 INSERT INTO admin_activity(user_id,action,target,details) VALUES(auth.uid(),'ai_block_released',_user::text,'AI-only block released by admin');
END $function$
;

CREATE OR REPLACE FUNCTION public.ai_save_budget(_s jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  UPDATE ai_budget_settings SET
    user_per_minute = coalesce((_s->>'user_per_minute')::int, user_per_minute),
    user_daily = coalesce((_s->>'user_daily')::int, user_daily),
    user_monthly = coalesce((_s->>'user_monthly')::int, user_monthly),
    org_daily = coalesce((_s->>'org_daily')::int, org_daily),
    org_monthly = coalesce((_s->>'org_monthly')::int, org_monthly),
    org_monthly_usd = coalesce((_s->>'org_monthly_usd')::numeric, org_monthly_usd),
    user_concurrent = coalesce((_s->>'user_concurrent')::int, user_concurrent),
    org_concurrent = coalesce((_s->>'org_concurrent')::int, org_concurrent),
    max_input_chars = coalesce((_s->>'max_input_chars')::int, max_input_chars),
    max_output_tokens = coalesce((_s->>'max_output_tokens')::int, max_output_tokens),
    timeout_ms = coalesce((_s->>'timeout_ms')::int, timeout_ms),
    alert_pct = coalesce((_s->>'alert_pct')::int, alert_pct),
    breaker_failures = coalesce((_s->>'breaker_failures')::int, breaker_failures),
    breaker_cooldown_s = coalesce((_s->>'breaker_cooldown_s')::int, breaker_cooldown_s),
    log_prompts = coalesce((_s->>'log_prompts')::boolean, log_prompts),
    breaker_open_until = CASE WHEN (_s->>'reset_breaker')::boolean THEN NULL ELSE breaker_open_until END,
    consecutive_failures = CASE WHEN (_s->>'reset_breaker')::boolean THEN 0 ELSE consecutive_failures END,
    updated_at = now(), updated_by = auth.uid()
  WHERE id = 1;
  INSERT INTO admin_activity(user_id, action, target, details) VALUES (auth.uid(), 'ai_budget_change', 'ai_budget_settings', left(_s::text, 1000));
END $function$
;

CREATE OR REPLACE FUNCTION public.ai_security_record(_user uuid, _code text, _confidence text DEFAULT 'high'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _until timestamptz; _hits integer; _threshold integer;
BEGIN
 IF _code NOT IN ('off_topic','unsafe_request','rate_limited','busy','account_required') THEN RAISE EXCEPTION 'invalid_security_code'; END IF;
 IF _confidence NOT IN ('high','low') THEN RAISE EXCEPTION 'invalid_confidence'; END IF;
 -- Never store events for identities that are not real role-holding accounts.
 IF _user IS NULL OR NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user) THEN
  RETURN jsonb_build_object('ok',false,'code','account_required','retry_after',0);
 END IF;
 PERFORM pg_advisory_xact_lock(hashtext('ai_security:' || _user::text));
 SELECT blocked_until INTO _until FROM ai_account_blocks WHERE user_id = _user;
 IF _until > now() THEN RETURN jsonb_build_object('ok',false,'code','temporarily_blocked','retry_after',ceil(extract(epoch FROM _until-now()))); END IF;
 INSERT INTO ai_security_events(user_id,code,confidence) VALUES (_user,_code,_confidence);
 IF _code IN ('off_topic','unsafe_request') THEN
  SELECT count(*) FILTER (WHERE confidence='high') + count(*) FILTER (WHERE confidence='low') / 2 INTO _hits
   FROM ai_security_events WHERE user_id=_user AND code IN ('off_topic','unsafe_request') AND occurred_at > now()-interval '10 minutes';
  _threshold := 5;
 ELSIF _code IN ('rate_limited','busy') THEN
  SELECT count(*) INTO _hits FROM ai_security_events WHERE user_id=_user AND code IN ('rate_limited','busy') AND occurred_at > now()-interval '1 minute';
  _threshold := 10;
 ELSE _hits:=0; _threshold:=1;
 END IF;
 IF _hits >= _threshold THEN
  INSERT INTO ai_account_blocks(user_id,blocked_until,reason) VALUES (_user,now()+interval '15 minutes',_code)
   ON CONFLICT(user_id) DO UPDATE SET blocked_until=excluded.blocked_until, reason=excluded.reason, updated_at=now();
  INSERT INTO admin_activity(user_id,action,target,details) VALUES (_user,'ai_temporary_block',_user::text,'AI-only block for 15 minutes: '||_code);
  INSERT INTO ai_block_history(user_id,reason,expires_at) VALUES (_user,_code,now()+interval '15 minutes');
  RETURN jsonb_build_object('ok',false,'code','temporarily_blocked','retry_after',900);
 END IF;
 RETURN jsonb_build_object('ok',false,'code',_code,'retry_after',0);
END $function$
;

CREATE OR REPLACE FUNCTION public.ai_suggestion_accept_item(_id uuid, _item_key text, _kind text, _item_id text, _payload jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  k text := btrim(coalesce(_item_key, ''));
  sug public.ai_suggestions;
  existing uuid;
  cur jsonb;
  payload jsonb;
  rid uuid;
BEGIN
  PERFORM public.feature_require_operation('ai_analyst');
  PERFORM public.feature_require_operation('requests');
  IF auth.uid() IS NULL OR public.is_active_admin(auth.uid()) IS NOT TRUE THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  IF char_length(k) = 0 OR char_length(k) > 300 THEN RAISE EXCEPTION 'invalid_key'; END IF;
  IF _kind IS NULL OR _kind NOT IN ('add','move') THEN RAISE EXCEPTION 'invalid_kind'; END IF;
  IF jsonb_typeof(_payload) IS DISTINCT FROM 'object' OR octet_length(_payload::text) > 20000 THEN
    RAISE EXCEPTION 'invalid_payload';
  END IF;

  -- Serialize concurrent decisions on this suggestion.
  SELECT * INTO sug FROM public.ai_suggestions WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;

  SELECT request_id INTO existing FROM public.ai_suggestion_requests
   WHERE suggestion_id = _id AND item_key = k;
  IF existing IS NOT NULL THEN RETURN existing; END IF; -- idempotent retry

  IF sug.status <> 'draft' THEN RAISE EXCEPTION 'not_draft'; END IF;
  IF sug.item_status->>k = 'dismissed' THEN RAISE EXCEPTION 'already_dismissed'; END IF;

  payload := _payload || jsonb_build_object('requesterName','AI Suggest','department','AI Suggest');
  IF _kind = 'move' THEN
    -- Derive the real technology identity and section; never trust a placeholder.
    SELECT data INTO cur FROM public.radar_items WHERE id = _item_id FOR SHARE;
    IF cur IS NULL THEN RAISE EXCEPTION 'technology_not_found'; END IF;
    IF cur->>'ring' = payload->>'ring' THEN RAISE EXCEPTION 'technology_already_in_ring'; END IF;
    payload := payload || jsonb_build_object('name', cur->>'name', 'quadrant', cur->>'quadrant');
  END IF;

  rid := public.submit_technology_request(_kind, CASE WHEN _kind = 'move' THEN _item_id ELSE '' END, payload);

  INSERT INTO public.ai_suggestion_requests(suggestion_id, item_key, request_id, created_by)
  VALUES (_id, k, rid, auth.uid());
  UPDATE public.ai_suggestions
     SET item_status = jsonb_set(item_status, ARRAY[k], to_jsonb('accepted'::text)),
         reviewed_by = auth.uid(), reviewed_at = now()
   WHERE id = _id;
  INSERT INTO public.admin_activity(user_id, action, target, details, source, outcome, trusted)
  VALUES (auth.uid(), 'ai_suggestion.item.accepted', _id::text, left(k || ' request ' || rid::text, 300),
          'database', 'success', true);
  RETURN rid;
END $function$
;

CREATE OR REPLACE FUNCTION public.ai_suggestion_review(_id uuid, _status text, _note text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
 PERFORM public.feature_require_operation('ai_analyst');
  IF auth.uid() IS NULL OR NOT can_edit_items(auth.uid()) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF _status NOT IN ('accepted','dismissed') THEN RAISE EXCEPTION 'invalid_status'; END IF;
  UPDATE ai_suggestions SET status = _status, reviewed_by = auth.uid(), reviewed_at = now(), review_note = left(COALESCE(_note,''), 1000)
  WHERE id = _id AND status = 'draft';
  IF NOT FOUND THEN RAISE EXCEPTION 'not_draft'; END IF;
  INSERT INTO admin_activity(user_id, action, target, details, source, outcome, trusted)
  VALUES (auth.uid(), 'ai_suggestion.' || _status, _id::text, left(_note, 300), 'database', 'success', true);
END $function$
;

CREATE OR REPLACE FUNCTION public.ai_suggestion_review_item(_id uuid, _item_key text, _status text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE prior text;
BEGIN
  PERFORM public.feature_require_operation('ai_analyst');
  IF auth.uid() IS NULL OR public.is_active_admin(auth.uid()) IS NOT TRUE THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  IF _status NOT IN ('accepted','dismissed') THEN RAISE EXCEPTION 'invalid_status'; END IF;
  IF _item_key IS NULL OR char_length(btrim(_item_key)) = 0 OR char_length(_item_key) > 300 THEN RAISE EXCEPTION 'invalid_key'; END IF;
  SELECT item_status->>btrim(_item_key) INTO prior FROM ai_suggestions WHERE id = _id AND status = 'draft' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_draft'; END IF;
  IF prior IS NOT NULL AND prior <> _status THEN RAISE EXCEPTION 'already_%', prior; END IF;
  IF _status = 'dismissed' AND EXISTS (SELECT 1 FROM ai_suggestion_requests
       WHERE suggestion_id = _id AND item_key = btrim(_item_key)) THEN
    RAISE EXCEPTION 'already_accepted';
  END IF;
  UPDATE ai_suggestions
    SET item_status = jsonb_set(item_status, ARRAY[btrim(_item_key)], to_jsonb(_status)),
        reviewed_by = auth.uid(),
        reviewed_at = now()
  WHERE id = _id AND status = 'draft';
  INSERT INTO admin_activity(user_id, action, target, details, source, outcome, trusted)
  VALUES (auth.uid(), 'ai_suggestion.item.' || _status, _id::text, left(btrim(_item_key), 300), 'database', 'success', true);
END $function$
;

CREATE OR REPLACE FUNCTION public.ai_trends_claim(_key text, _scheduled boolean, _period date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE s public.ai_trends_state; token uuid; current_week date := date_trunc('week',now() AT TIME ZONE 'UTC')::date;
BEGIN
 IF NOT public.feature_enabled('trends') OR NOT public.feature_enabled('ai_trends') OR NOT public.feature_enabled('ai') THEN RETURN jsonb_build_object('ok',false,'code','feature_disabled'); END IF;
 IF _scheduled IS NULL OR _period IS DISTINCT FROM current_week OR _key IS NULL OR length(_key)>80 OR _key !~ '^[A-Za-z0-9_-]{8,80}$' OR (_scheduled AND _key<>'cron-trends-en-'||current_week::text) THEN RETURN jsonb_build_object('ok',false,'code','bad_request'); END IF;
 SELECT * INTO s FROM public.ai_trends_state WHERE id=1 FOR UPDATE;
 IF _scheduled AND NOT s.weekly_enabled THEN RETURN jsonb_build_object('ok',false,'code','weekly_disabled'); END IF;
 IF s.lease_token IS NOT NULL THEN
  IF s.lease_until>now() THEN RETURN jsonb_build_object('ok',false,'code','busy'); END IF;
  UPDATE public.ai_trends_state SET paused='unknown_outcome' WHERE id=1;
  RETURN jsonb_build_object('ok',false,'code','unknown_outcome');
 END IF;
 IF s.paused='unknown_outcome' THEN RETURN jsonb_build_object('ok',false,'code','unknown_outcome'); END IF;
 IF _scheduled AND s.paused IS NOT NULL THEN RETURN jsonb_build_object('ok',false,'code','paused'); END IF;
 IF _scheduled AND s.updated_at IS NOT NULL AND s.updated_at>now()-interval '7 days' THEN RETURN jsonb_build_object('ok',false,'code','fresh'); END IF;
 INSERT INTO public.ai_trends_requests(request_key) VALUES(_key) ON CONFLICT DO NOTHING;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','duplicate'); END IF;
 token:=gen_random_uuid();
 UPDATE public.ai_trends_state SET lease_token=token,lease_until=now()+interval '10 minutes',last_request=_key,paused=NULL WHERE id=1;
 RETURN jsonb_build_object('ok',true,'token',token);
END $function$
;

CREATE OR REPLACE FUNCTION public.ai_trends_finish(_token uuid, _report jsonb, _model text, _host text, _error text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE s public.ai_trends_state;
BEGIN
 SELECT * INTO s FROM public.ai_trends_state WHERE id=1 FOR UPDATE;
 IF _token IS NULL OR s.lease_token IS DISTINCT FROM _token OR s.lease_until<=now() THEN RETURN false; END IF;
 IF _report IS NOT NULL AND (_error IS NOT NULL OR jsonb_typeof(_report)<>'object' OR jsonb_typeof(_report->'technologies') IS DISTINCT FROM 'array' OR length(_report::text)>100000 OR length(_model)>200 OR length(_host)>250) THEN RAISE EXCEPTION 'invalid_report'; END IF;
 UPDATE public.ai_trends_state SET
  report=CASE WHEN _report IS NOT NULL THEN _report ELSE report END,
  updated_at=CASE WHEN _report IS NOT NULL THEN now() ELSE updated_at END,
  period=CASE WHEN _report IS NOT NULL THEN date_trunc('week',now() AT TIME ZONE 'UTC')::date ELSE period END,
  model=CASE WHEN _report IS NOT NULL THEN _model ELSE model END,
  provider_host=CASE WHEN _report IS NOT NULL THEN _host ELSE provider_host END,
  paused=CASE WHEN _report IS NOT NULL THEN NULL ELSE left(coalesce(_error,'unknown_outcome'),60) END,
  lease_token=NULL,lease_until=NULL WHERE id=1;
 RETURN true;
END $function$
;

CREATE OR REPLACE FUNCTION public.ai_trends_read()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
 IF NOT public.feature_allowed('ai_trends',auth.uid()) THEN RAISE EXCEPTION 'feature_disabled'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=auth.uid()) THEN RAISE EXCEPTION 'forbidden'; END IF;
 RETURN (SELECT jsonb_build_object('report',report,'updatedAt',updated_at,'period',period,'paused',paused,'running',lease_token IS NOT NULL,'weeklyEnabled',weekly_enabled) FROM public.ai_trends_state WHERE id=1);
END $function$
;

CREATE OR REPLACE FUNCTION public.ai_unpriced_models(_models text[])
 RETURNS TABLE(model text, configured boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _cfg text;
BEGIN
  IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'Admins only' USING ERRCODE = '42501'; END IF;
  IF coalesce(cardinality(_models), 0) > 20 THEN RAISE EXCEPTION 'Too many models' USING ERRCODE = '22023'; END IF;
  SELECT nullif(btrim(ps.model), '') INTO _cfg FROM public.ai_provider_settings ps WHERE ps.id = 1;
  RETURN QUERY
    SELECT DISTINCT m.x, m.x = _cfg
    FROM unnest(array_append(coalesce(_models, ARRAY[]::text[]), _cfg)) AS m(x)
    WHERE m.x IS NOT NULL AND length(m.x) BETWEEN 1 AND 200
      AND NOT EXISTS (SELECT 1 FROM public.ai_model_prices p WHERE p.model = m.x)
    ORDER BY 1;
END $function$
;

CREATE OR REPLACE FUNCTION public.ai_usage_policy()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT jsonb_build_object('user_per_minute',user_per_minute,'user_daily',user_daily,'user_monthly',user_monthly,
    'org_daily',org_daily,'org_monthly',org_monthly,'org_monthly_usd',org_monthly_usd,
    'user_concurrent',user_concurrent,'org_concurrent',org_concurrent,'max_input_chars',max_input_chars,
    'max_output_tokens',max_output_tokens,'timeout_ms',timeout_ms,'breaker_failures',breaker_failures,
    'breaker_cooldown_s',breaker_cooldown_s,'log_prompts',log_prompts)
  FROM public.ai_budget_settings WHERE id=1
$function$
;

CREATE OR REPLACE FUNCTION public.ai_usage_summary()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE s public.ai_budget_settings; _day timestamptz := date_trunc('day', now()); _month timestamptz := date_trunc('month', now()); _r jsonb;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  SELECT * INTO s FROM ai_budget_settings WHERE id = 1;
  SELECT jsonb_build_object(
    'settings', to_jsonb(s) - 'updated_by',
    'today', (SELECT jsonb_build_object('requests', count(*), 'errors', count(*) FILTER (WHERE status IN ('error','timeout')), 'cost_usd', coalesce(sum(cost_usd),0),
              'avg_latency_ms', coalesce(round(avg(latency_ms) FILTER (WHERE status='ok')),0), 'tokens', coalesce(sum(coalesce(tokens_in,0)+coalesce(tokens_out,0)),0)) FROM ai_usage WHERE started_at >= _day),
    'month', (SELECT jsonb_build_object('requests', count(*), 'errors', count(*) FILTER (WHERE status IN ('error','timeout')), 'cost_usd', coalesce(sum(cost_usd),0),
              'cost_known', count(*) FILTER (WHERE cost_usd IS NOT NULL)) FROM ai_usage WHERE started_at >= _month),
    'running', (SELECT count(*) FROM ai_usage WHERE status = 'running'),
    'blocked_today', (SELECT coalesce(jsonb_object_agg(code, hits), '{}'::jsonb) FROM ai_usage_blocked WHERE day = current_date),
    'errors_recent', (SELECT coalesce(jsonb_agg(jsonb_build_object('at', started_at, 'kind', kind, 'status', status, 'code', error_code) ORDER BY started_at DESC), '[]'::jsonb)
              FROM (SELECT * FROM ai_usage WHERE status IN ('error','timeout') ORDER BY started_at DESC LIMIT 10) e)
  ) INTO _r;
  RETURN _r;
END $function$
;

CREATE OR REPLACE FUNCTION public.api_key_create(_name text, _scopes text[], _expires_at timestamp with time zone, _hash text, _prefix text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _id uuid;
BEGIN
 PERFORM public.feature_require_operation('api_keys');
 IF NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
 IF _expires_at IS NOT NULL AND _expires_at <= now() THEN RAISE EXCEPTION 'invalid_expiry'; END IF;
 INSERT INTO public.api_keys(name,prefix,key_hash,scopes,created_by,expires_at) VALUES(btrim(_name),_prefix,_hash,_scopes,auth.uid(),_expires_at) RETURNING id INTO _id;
 INSERT INTO public.admin_activity(user_id,action,target,details) VALUES(auth.uid(),'api_key_create',_id::text,'scopes=' || array_to_string(_scopes,','));
 RETURN _id;
END $function$
;

CREATE OR REPLACE FUNCTION public.api_key_revoke(_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
 PERFORM public.feature_require_operation('api_keys');
 IF NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
 UPDATE public.api_keys SET revoked_at=now() WHERE id=_id AND revoked_at IS NULL;
 IF FOUND THEN INSERT INTO public.admin_activity(user_id,action,target,details) VALUES(auth.uid(),'api_key_revoke',_id::text,'API key revoked'); END IF;
END $function$
;

CREATE OR REPLACE FUNCTION public.api_key_verify(_hash text)
 RETURNS TABLE(id uuid, scopes text[])
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
 IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
 RETURN QUERY UPDATE public.api_keys k SET last_used_at=now() WHERE k.key_hash=_hash AND k.revoked_at IS NULL AND (k.expires_at IS NULL OR k.expires_at>now()) RETURNING k.id,k.scopes;
END $function$
;

CREATE OR REPLACE FUNCTION public.api_keys_list()
 RETURNS TABLE(id uuid, name text, prefix text, scopes text[], created_by uuid, created_at timestamp with time zone, expires_at timestamp with time zone, revoked_at timestamp with time zone, last_used_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
 PERFORM public.feature_require_operation('api_keys');
 IF NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
 RETURN QUERY SELECT k.id,k.name,k.prefix,k.scopes,k.created_by,k.created_at,k.expires_at,k.revoked_at,k.last_used_at FROM public.api_keys k ORDER BY k.created_at DESC;
END $function$
;

CREATE OR REPLACE FUNCTION public.api_rate_hit(_client text, _endpoint text, _tier text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _limit integer; _win timestamptz := date_trunc('minute', now()); _count integer;
BEGIN
  IF _client IS NULL OR length(_client) <> 64 OR _endpoint IS NULL OR length(_endpoint) > 40 THEN
    RETURN jsonb_build_object('allowed', false, 'limit', 0, 'remaining', 0, 'reset', extract(epoch FROM _win + interval '1 minute')::bigint);
  END IF;
  _limit := CASE _tier WHEN 'api_key' THEN 1000 WHEN 'authenticated' THEN 100 ELSE 10 END;
  INSERT INTO api_rate_limits(client_hash, endpoint, window_start, request_count)
  VALUES (_client, _endpoint, _win, 1)
  ON CONFLICT (client_hash, endpoint, window_start) DO UPDATE SET request_count = api_rate_limits.request_count + 1
  RETURNING request_count INTO _count;
  IF _count > _limit THEN
    UPDATE api_rate_limits SET limited_count = limited_count + 1 WHERE client_hash = _client AND endpoint = _endpoint AND window_start = _win;
  END IF;
  -- Opportunistic prune uses the same rule as retention_prune: 7 days, never limited windows.
  IF random() < 0.02 THEN DELETE FROM api_rate_limits WHERE window_start < now() - interval '7 days' AND limited_count = 0; END IF;
  RETURN jsonb_build_object('allowed', _count <= _limit, 'limit', _limit, 'remaining', greatest(_limit - _count, 0),
    'reset', extract(epoch FROM _win + interval '1 minute')::bigint);
END $function$
;

CREATE OR REPLACE FUNCTION public.api_rate_hit_window(_client text, _endpoint text, _limit integer, _window_seconds integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _win timestamptz; _count integer;
BEGIN
  IF _client IS NULL OR length(_client) <> 64 OR _endpoint IS NULL OR length(_endpoint) > 40
     OR _limit < 1 OR _window_seconds < 60 OR _window_seconds > 86400 THEN
    RETURN jsonb_build_object('allowed', false, 'limit', 0, 'remaining', 0, 'reset', extract(epoch FROM now())::bigint + 60);
  END IF;
  _win := to_timestamp(floor(extract(epoch FROM now()) / _window_seconds) * _window_seconds);
  INSERT INTO api_rate_limits(client_hash, endpoint, window_start, request_count)
  VALUES (_client, _endpoint, _win, 1)
  ON CONFLICT (client_hash, endpoint, window_start) DO UPDATE SET request_count = api_rate_limits.request_count + 1
  RETURNING request_count INTO _count;
  IF _count > _limit THEN
    UPDATE api_rate_limits SET limited_count = limited_count + 1 WHERE client_hash = _client AND endpoint = _endpoint AND window_start = _win;
  END IF;
  RETURN jsonb_build_object('allowed', _count <= _limit, 'limit', _limit, 'remaining', greatest(_limit - _count, 0),
    'reset', extract(epoch FROM _win)::bigint + _window_seconds);
END $function$
;

CREATE OR REPLACE FUNCTION public.api_rate_top()
 RETURNS TABLE(client_hash text, endpoint text, limited bigint, last_seen timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  RETURN QUERY SELECT left(r.client_hash, 12), r.endpoint, sum(r.limited_count)::bigint, max(r.window_start)
    FROM api_rate_limits r WHERE r.limited_count > 0 AND r.window_start > now() - interval '1 day'
    GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 20;
END $function$
;

CREATE OR REPLACE FUNCTION public.assert_admin_removable(_target uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if auth.uid() is null or not public.has_role(auth.uid(), 'admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext('public.user_roles.admins'));
  if public.is_active_admin(_target) and not exists (
    select 1 from public.user_roles r join auth.users u on u.id = r.user_id
    where r.role = 'admin' and r.user_id <> _target
      and (u.banned_until is null or u.banned_until <= now())
  ) then
    raise exception 'last_admin' using errcode = 'P0001';
  end if;
end $function$
;

CREATE OR REPLACE FUNCTION public.assessment_compute_score(_assessment_id uuid)
 RETURNS numeric
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT CASE WHEN count(*) FILTER (WHERE s.score IS NULL) > 0 OR count(c.key) = 0 THEN NULL
    ELSE round(sum(s.score * c.weight)::numeric / 100, 2) END
  FROM public.assessment_criteria c
  LEFT JOIN public.tech_assessment_scores s ON s.criterion_key = c.key AND s.assessment_id = _assessment_id
  WHERE c.active;
$function$
;

CREATE OR REPLACE FUNCTION public.assessment_criteria_save(_criteria jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _total int; _count int;
BEGIN
 PERFORM public.feature_require_operation('assessments');
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  IF jsonb_typeof(COALESCE(_criteria, '[]')) <> 'array' THEN RAISE EXCEPTION 'invalid_criteria'; END IF;

  CREATE TEMPORARY TABLE _crit ON COMMIT DROP AS
    SELECT e.value->>'key' AS key, e.value->>'name_en' AS name_en, e.value->>'name_ar' AS name_ar,
           (e.value->>'weight')::int AS weight, COALESCE((e.value->>'sort')::int, 0) AS sort,
           COALESCE((e.value->>'active')::boolean, true) AS active
    FROM jsonb_array_elements(_criteria) e;

  IF EXISTS (SELECT 1 FROM _crit WHERE key IS NULL OR name_en IS NULL OR name_ar IS NULL OR weight IS NULL OR weight < 0 OR weight > 100) THEN
    RAISE EXCEPTION 'invalid_criteria';
  END IF;
  SELECT COALESCE(sum(weight), 0), count(*) INTO _total, _count FROM _crit WHERE active;
  IF _count = 0 OR _total <> 100 THEN RAISE EXCEPTION 'weights_must_sum_100' USING DETAIL = _total::text; END IF;

  UPDATE public.assessment_criteria c SET active = false
  WHERE c.active AND NOT EXISTS (SELECT 1 FROM _crit n WHERE n.key = c.key AND n.active);

  INSERT INTO public.assessment_criteria (key, name_en, name_ar, weight, sort, active)
  SELECT key, name_en, name_ar, weight, sort, active FROM _crit
  ON CONFLICT (key) DO UPDATE SET name_en = EXCLUDED.name_en, name_ar = EXCLUDED.name_ar,
    weight = EXCLUDED.weight, sort = EXCLUDED.sort, active = EXCLUDED.active;

  RETURN jsonb_build_object('count', _count, 'total_weight', _total);
END $function$
;

CREATE OR REPLACE FUNCTION public.assessment_events_immutable()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  RAISE EXCEPTION 'assessment_history_immutable' USING ERRCODE = '42501';
END $function$
;

CREATE OR REPLACE FUNCTION public.assessment_set_status(_assessment_id uuid, _status text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _cur public.tech_assessments; _action text;
BEGIN
 PERFORM public.feature_require_operation('assessments');
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  SELECT * INTO _cur FROM public.tech_assessments WHERE id = _assessment_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
  IF _status NOT IN ('draft', 'in_review', 'approved') THEN RAISE EXCEPTION 'invalid_status'; END IF;

  IF _status = 'in_review' THEN
    IF _cur.status <> 'draft' THEN RAISE EXCEPTION 'invalid_transition'; END IF;
    IF _cur.assessor_id <> auth.uid() AND NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
    IF _cur.weighted_score IS NULL THEN RAISE EXCEPTION 'missing_scores'; END IF;
    _action := 'submit';
  ELSIF _status = 'approved' THEN
    IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
    IF _cur.status <> 'in_review' THEN RAISE EXCEPTION 'invalid_transition'; END IF;
    IF _cur.weighted_score IS NULL THEN RAISE EXCEPTION 'missing_scores'; END IF;
    _action := 'approve';
  ELSE
    IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
    IF _cur.status <> 'in_review' THEN RAISE EXCEPTION 'invalid_transition'; END IF;
    _action := 'return_draft';
  END IF;

  UPDATE public.tech_assessments SET status = _status, updated_at = now() WHERE id = _assessment_id;
  INSERT INTO public.tech_assessment_events (assessment_id, action, actor_id, payload)
  VALUES (_assessment_id, _action, auth.uid(), jsonb_build_object('from', _cur.status, 'to', _status));
  RETURN jsonb_build_object('id', _assessment_id, 'status', _status);
END $function$
;

CREATE OR REPLACE FUNCTION public.assessment_upsert(_item_id text, _rationale text, _evidence_links jsonb, _next_review_date date, _scores jsonb, _assessment_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  _id uuid; _cur public.tech_assessments; _key text; _score int; _note text;
  _active_count int; _weighted numeric;
BEGIN
 PERFORM public.feature_require_operation('assessments');
  IF auth.uid() IS NULL OR NOT public.technology_metadata_allowed(auth.uid(),_item_id,(SELECT data->>'quadrant' FROM public.radar_items WHERE id=_item_id)) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.radar_items WHERE id = _item_id) THEN RAISE EXCEPTION 'not_found'; END IF;
  IF length(COALESCE(_rationale, '')) < 3 THEN RAISE EXCEPTION 'rationale_required'; END IF;
  IF jsonb_typeof(COALESCE(_evidence_links, '[]')) <> 'array' OR jsonb_array_length(COALESCE(_evidence_links, '[]')) > 20 THEN RAISE EXCEPTION 'invalid_evidence'; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements_text(COALESCE(_evidence_links, '[]')) u WHERE u !~ '^https://' OR length(u) > 500) THEN RAISE EXCEPTION 'invalid_evidence_url'; END IF;
  IF jsonb_typeof(COALESCE(_scores, '{}')) <> 'object' THEN RAISE EXCEPTION 'invalid_scores'; END IF;

  SELECT count(*) INTO _active_count FROM public.assessment_criteria WHERE active;

  FOR _key, _score, _note IN
    SELECT e.key, (e.value->>'score')::int, left(COALESCE(e.value->>'note', ''), 1000)
    FROM jsonb_each(_scores) e
  LOOP
    IF NOT EXISTS (SELECT 1 FROM public.assessment_criteria WHERE key = _key AND active) THEN RAISE EXCEPTION 'unknown_criterion' USING DETAIL = _key; END IF;
    IF _score IS NULL OR _score < 1 OR _score > 5 THEN RAISE EXCEPTION 'invalid_score' USING DETAIL = _key; END IF;
  END LOOP;

  IF _assessment_id IS NULL THEN
    INSERT INTO public.tech_assessments (item_id, assessor_id, rationale, evidence_links, next_review_date)
    VALUES (_item_id, auth.uid(), trim(_rationale), COALESCE(_evidence_links, '[]'), _next_review_date)
    RETURNING id INTO _id;
    INSERT INTO public.tech_assessment_events (assessment_id, action, actor_id, payload)
    VALUES (_id, 'create', auth.uid(), jsonb_build_object('item_id', _item_id));
  ELSE
    SELECT * INTO _cur FROM public.tech_assessments WHERE id = _assessment_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
    IF _cur.status = 'approved' THEN RAISE EXCEPTION 'assessment_locked'; END IF;
    IF _cur.assessor_id <> auth.uid() AND NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
    _id := _assessment_id;
    UPDATE public.tech_assessments
    SET rationale = trim(_rationale), evidence_links = COALESCE(_evidence_links, '[]'), next_review_date = _next_review_date, updated_at = now()
    WHERE id = _id;
    DELETE FROM public.tech_assessment_scores WHERE assessment_id = _id;
    INSERT INTO public.tech_assessment_events (assessment_id, action, actor_id, payload)
    VALUES (_id, 'update', auth.uid(), jsonb_build_object('item_id', _cur.item_id));
  END IF;

  INSERT INTO public.tech_assessment_scores (assessment_id, criterion_key, score, note)
  SELECT _id, e.key, (e.value->>'score')::int, left(COALESCE(e.value->>'note', ''), 1000)
  FROM jsonb_each(_scores) e;

  UPDATE public.tech_assessments SET weighted_score = public.assessment_compute_score(_id) WHERE id = _id
  RETURNING weighted_score INTO _weighted;

  RETURN jsonb_build_object('id', _id, 'weighted_score', _weighted, 'criteria_expected', _active_count);
END $function$
;

CREATE OR REPLACE FUNCTION public.audit_log_export(_rows integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'admins only' USING ERRCODE = '42501'; END IF;
  INSERT INTO admin_activity(user_id, email, action, details, source)
  VALUES (auth.uid(), (SELECT email FROM auth.users WHERE id = auth.uid()), 'audit.export', 'rows=' || greatest(_rows, 0), 'database');
END $function$
;

CREATE OR REPLACE FUNCTION public.audit_prune()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _n int;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'admins only' USING ERRCODE = '42501'; END IF;
  PERFORM set_config('app.audit_prune', 'on', true);
  DELETE FROM admin_activity WHERE created_at < now() - interval '730 days';
  GET DIAGNOSTICS _n = ROW_COUNT;
  PERFORM set_config('app.audit_prune', 'off', true);
  INSERT INTO admin_activity(user_id, action, details, source) VALUES (auth.uid(), 'audit.prune', 'deleted=' || _n, 'database');
  RETURN _n;
END $function$
;

CREATE OR REPLACE FUNCTION public.audit_record(_actor uuid, _action text, _target text, _outcome text, _details text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  INSERT INTO admin_activity(user_id, email, action, target, details, source, outcome)
  VALUES (_actor, (SELECT email FROM auth.users WHERE id = _actor), left(_action, 80), left(_target, 200), left(_details, 500), 'server', _outcome);
END $function$
;

CREATE OR REPLACE FUNCTION public.bootstrap_admin(_user_id uuid, _mode text DEFAULT 'bootstrap'::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare _email text;
begin
  if coalesce(auth.role(), '') <> 'service_role' and current_user not in ('postgres','supabase_admin') then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if _mode not in ('bootstrap','recovery') then raise exception 'invalid mode'; end if;
  perform pg_advisory_xact_lock(hashtext('public.bootstrap_admin'));
  select email into _email from auth.users where id = _user_id;
  if _email is null then raise exception 'user not found'; end if;
  if exists (select 1 from public.user_roles where role = 'admin') then
    raise exception 'an administrator already exists';
  end if;
  if _mode = 'bootstrap' then
    if exists (select 1 from public.admin_bootstrap) then
      raise exception 'bootstrap already performed; use recovery';
    end if;
    insert into public.admin_bootstrap(id, user_id) values (1, _user_id);
  elsif not exists (select 1 from public.admin_bootstrap) then
    raise exception 'bootstrap not performed yet';
  end if;
  insert into public.user_roles(user_id, role) values (_user_id, 'admin')
  on conflict (user_id) do update set role = 'admin';
  insert into public.admin_activity(user_id, email, action, target, details)
  values (_user_id, _email, 'admin_' || _mode, _user_id::text, 'Server-side ' || _mode || ' operation');
end $function$
;

CREATE OR REPLACE FUNCTION public.can_access_request(_uid uuid, _id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
 SELECT _uid IS NOT NULL AND public.r11_may_inspect(_uid)
    AND (public.can_edit_items(_uid)
         OR (public.request_owner_eligible(_uid)
             AND EXISTS (SELECT 1 FROM public.technology_requests WHERE id=_id AND user_id=_uid)))
$function$
;

CREATE OR REPLACE FUNCTION public.can_access_request_path(_uid uuid, _path text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE folder text := split_part(coalesce(_path,''),'/',1);
BEGIN
 IF folder !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN RETURN false; END IF;
 RETURN public.can_access_request(_uid, folder::uuid);
END $function$
;

CREATE OR REPLACE FUNCTION public.can_edit_items(_user_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select public.r11_may_inspect(_user_id)
     and exists (select 1 from public.user_roles r where r.user_id = _user_id and r.role::text in ('admin','editor')
                 and public.session_policy_ok(_user_id, r.role))
     and public.is_not_suspended(_user_id)
$function$
;

CREATE OR REPLACE FUNCTION public.can_edit_quadrant(_uid uuid, _quadrant text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT public.has_role(_uid, 'admin') OR public.perm_can_quadrant(_uid, _quadrant, true) $function$
;

CREATE OR REPLACE FUNCTION public.comment_authors(_ids uuid[])
 RETURNS TABLE(user_id uuid, display_name text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT u.id, split_part(u.email, '@', 1)
  FROM auth.users u
  WHERE u.id = ANY(_ids) AND auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.item_comments c
      WHERE c.user_id = u.id
        AND (c.hidden_by IS NULL OR c.user_id = auth.uid() OR public.is_active_admin(auth.uid()))
    )
$function$
;

CREATE OR REPLACE FUNCTION public.committee_access()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT auth.uid() IS NOT NULL AND public.feature_allowed('governance_committee', auth.uid())
    AND public.committee_is_manager(auth.uid())
$function$
;

CREATE OR REPLACE FUNCTION public.committee_action_remove(_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  PERFORM public.committee_require();
  DELETE FROM public.committee_actions WHERE id = _id;
END $function$
;

CREATE OR REPLACE FUNCTION public.committee_action_save(_id uuid, _meeting uuid, _description text, _owner_member uuid, _owner_name text, _due date, _status text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _r uuid;
BEGIN
  PERFORM public.committee_require();
  IF coalesce(btrim(_description), '') = '' THEN RAISE EXCEPTION 'description_required'; END IF;
  IF coalesce(_status, 'open') NOT IN ('open','done') THEN RAISE EXCEPTION 'invalid_status'; END IF;
  IF _id IS NULL THEN
    INSERT INTO public.committee_actions(meeting_id, description, owner_member_id, owner_name, due_date, status)
    VALUES (_meeting, btrim(_description), _owner_member, btrim(coalesce(_owner_name, '')), _due, coalesce(_status, 'open')) RETURNING id INTO _r;
  ELSE
    UPDATE public.committee_actions SET description = btrim(_description), owner_member_id = _owner_member,
      owner_name = btrim(coalesce(_owner_name, '')), due_date = _due, status = coalesce(_status, 'open')
    WHERE id = _id AND meeting_id = _meeting RETURNING id INTO _r;
    IF _r IS NULL THEN RAISE EXCEPTION 'not_found'; END IF;
  END IF;
  RETURN _r;
END $function$
;

CREATE OR REPLACE FUNCTION public.committee_action_set_status(_id uuid, _status text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _old text;
BEGIN
  PERFORM public.committee_require();
  IF _status IS NULL OR _status NOT IN ('open','in_progress','done') THEN RAISE EXCEPTION 'invalid_status'; END IF;
  SELECT status INTO _old FROM public.committee_actions WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
  IF _old = _status THEN RETURN; END IF;
  PERFORM set_config('app.committee_action_status', 'on', true);
  UPDATE public.committee_actions SET status = _status WHERE id = _id;
  PERFORM set_config('app.committee_action_status', 'off', true);
  PERFORM public.committee_audit('committee.action_status', _id::text, _old || ' -> ' || _status);
END $function$
;

CREATE OR REPLACE FUNCTION public.committee_action_upsert(_id uuid, _meeting uuid, _item uuid, _description text, _owner_member uuid, _owner_name text, _due date, _status text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _r uuid;
BEGIN
  PERFORM public.committee_require();
  IF coalesce(btrim(_description), '') = '' THEN RAISE EXCEPTION 'description_required'; END IF;
  IF coalesce(_status, 'open') NOT IN ('open','in_progress','done') THEN RAISE EXCEPTION 'invalid_status'; END IF;
  IF _item IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.committee_agenda_items WHERE id = _item AND meeting_id = _meeting) THEN
    RAISE EXCEPTION 'invalid_agenda_item';
  END IF;
  IF _owner_member IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.committee_members WHERE id = _owner_member) THEN
    RAISE EXCEPTION 'invalid_owner';
  END IF;
  IF _id IS NULL THEN
    INSERT INTO public.committee_actions(meeting_id, agenda_item_id, description, owner_member_id, owner_name, due_date, status)
    VALUES (_meeting, _item, left(btrim(_description), 500), _owner_member, left(btrim(coalesce(_owner_name, '')), 120), _due, coalesce(_status, 'open'))
    RETURNING id INTO _r;
  ELSE
    UPDATE public.committee_actions SET agenda_item_id = _item, description = left(btrim(_description), 500), owner_member_id = _owner_member,
      owner_name = left(btrim(coalesce(_owner_name, '')), 120), due_date = _due, status = coalesce(_status, 'open')
    WHERE id = _id AND meeting_id = _meeting RETURNING id INTO _r;
    IF _r IS NULL THEN RAISE EXCEPTION 'not_found'; END IF;
  END IF;
  PERFORM public.committee_audit('committee.action_saved', _r::text, coalesce(_status, 'open'));
  RETURN _r;
END $function$
;

CREATE OR REPLACE FUNCTION public.committee_agenda_add(_meeting uuid, _kind text, _ref text, _entry integer, _title text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _r uuid; _title_t text; _item text; _snap jsonb; _row record; _e jsonb;
  _prop text; _pq text; _pr text; _cur text;
BEGIN
  PERFORM public.committee_require();
  IF NOT EXISTS (SELECT 1 FROM public.committee_meetings WHERE id = _meeting) THEN RAISE EXCEPTION 'not_found'; END IF;
  IF _kind = 'radar' THEN
    SELECT id, data, revision INTO _row FROM public.radar_items WHERE id = _ref;
    IF NOT FOUND THEN RAISE EXCEPTION 'source_not_found'; END IF;
    _title_t := _row.data->>'name'; _item := _row.id;
    _snap := jsonb_build_object('name', _row.data->>'name', 'ring', _row.data->>'ring', 'quadrant', _row.data->>'quadrant', 'revision', _row.revision);
  ELSIF _kind = 'request' THEN
    SELECT id, kind, status, item_id, payload INTO _row FROM public.technology_requests WHERE id::text = _ref;
    IF NOT FOUND THEN RAISE EXCEPTION 'source_not_found'; END IF;
    _title_t := coalesce(_row.payload->>'name', _row.kind); _item := _row.item_id;
    _snap := jsonb_build_object('kind', _row.kind, 'status', _row.status, 'ring', _row.payload->>'ring', 'quadrant', _row.payload->>'quadrant');
    IF _item IS NULL THEN _prop := 'add'; _pq := _row.payload->>'quadrant'; _pr := _row.payload->>'ring';
    ELSIF _row.kind = 'remove' THEN _prop := 'remove';
    ELSIF _row.payload->>'ring' IS NOT NULL THEN _prop := 'move'; _pr := _row.payload->>'ring'; END IF;
  ELSIF _kind = 'ai' THEN
    SELECT id, kind, period, content INTO _row FROM public.ai_suggestions WHERE id::text = _ref;
    IF NOT FOUND THEN RAISE EXCEPTION 'source_not_found'; END IF;
    _e := CASE WHEN _row.kind = 'monthly_candidates' THEN _row.content->'candidates' ELSE _row.content->'reviews' END -> coalesce(_entry, -1);
    IF _e IS NULL THEN RAISE EXCEPTION 'source_not_found'; END IF;
    _title_t := _e->>'name';
    IF _row.kind = 'monthly_ring_review' AND EXISTS (SELECT 1 FROM public.radar_items WHERE id = _e->>'ref') THEN _item := _e->>'ref'; END IF;
    _snap := jsonb_build_object('suggestionKind', _row.kind, 'period', _row.period, 'entry', _entry,
      'quadrant', _e->>'quadrant', 'ring', coalesce(_e->>'ring', _e->>'current'), 'suggestedRing', _e->>'suggested', 'reason', left(_e->>'reason', 500));
    IF _item IS NULL THEN _prop := 'add'; _pq := _e->>'quadrant'; _pr := _e->>'ring';
    ELSE _prop := 'move'; _pr := _e->>'suggested'; END IF;
  ELSIF _kind = 'new' THEN
    _title_t := btrim(coalesce(_title, '')); _snap := '{}'::jsonb;
  ELSE RAISE EXCEPTION 'invalid_source'; END IF;
  IF coalesce(btrim(_title_t), '') = '' THEN RAISE EXCEPTION 'title_required'; END IF;
  -- Keep only a valid prefill; anything incomplete is left for the Review stage.
  IF _prop = 'add' AND (NOT public.committee_valid_quadrant(_pq) OR public.ring_rank(_pr) IS NULL) THEN _prop := NULL; END IF;
  IF _prop IN ('move','remove') THEN
    SELECT data->>'ring' INTO _cur FROM public.radar_items WHERE id = _item;
    IF _cur IS NULL OR (_prop = 'move' AND (public.ring_rank(_pr) IS NULL OR _pr = _cur)) THEN _prop := NULL; END IF;
  END IF;
  INSERT INTO public.committee_agenda_items(meeting_id, sort, source_kind, source_ref, item_id, title, source_snapshot,
    proposal, proposal_quadrant, proposal_ring)
  VALUES (_meeting, coalesce((SELECT max(sort) + 1 FROM public.committee_agenda_items WHERE meeting_id = _meeting), 0),
    _kind, CASE WHEN _kind = 'new' THEN NULL ELSE _ref END, _item, left(btrim(_title_t), 160), _snap,
    _prop, CASE WHEN _prop = 'add' THEN left(_pq, 80) END, CASE WHEN _prop IN ('add','move') THEN _pr END) RETURNING id INTO _r;
  RETURN _r;
END $function$
;

CREATE OR REPLACE FUNCTION public.committee_agenda_remove(_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  PERFORM public.committee_require();
  IF EXISTS (SELECT 1 FROM public.committee_agenda_items WHERE id = _id AND applied_at IS NOT NULL) THEN RAISE EXCEPTION 'already_applied'; END IF;
  DELETE FROM public.committee_agenda_items WHERE id = _id;
END $function$
;

CREATE OR REPLACE FUNCTION public.committee_agenda_reorder(_meeting uuid, _ids uuid[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  PERFORM public.committee_require();
  IF coalesce(cardinality(_ids), 0) <> (SELECT count(*) FROM public.committee_agenda_items WHERE meeting_id = _meeting)
     OR EXISTS (SELECT 1 FROM unnest(_ids) x WHERE NOT EXISTS (SELECT 1 FROM public.committee_agenda_items a WHERE a.id = x AND a.meeting_id = _meeting))
     OR (SELECT count(DISTINCT x) FROM unnest(_ids) x) <> cardinality(_ids) THEN
    RAISE EXCEPTION 'invalid_order';
  END IF;
  UPDATE public.committee_agenda_items a SET sort = o.n - 1
  FROM unnest(_ids) WITH ORDINALITY AS o(id, n) WHERE a.id = o.id AND a.sort IS DISTINCT FROM o.n - 1;
END $function$
;

CREATE OR REPLACE FUNCTION public.committee_agenda_sources()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  PERFORM public.committee_require();
  RETURN jsonb_build_object(
    'requestsEnabled', public.feature_allowed('requests', auth.uid()),
    'aiEnabled', public.feature_allowed('ai_monthly_review', auth.uid()),
    'items', coalesce((SELECT jsonb_agg(jsonb_build_object('id', i.id, 'name', i.data->>'name', 'ring', i.data->>'ring',
       'quadrant', i.data->>'quadrant', 'revision', i.revision) ORDER BY lower(i.data->>'name')) FROM public.radar_items i), '[]'),
    'requests', coalesce((SELECT jsonb_agg(jsonb_build_object('id', r.id, 'title', coalesce(r.payload->>'name', r.kind), 'kind', r.kind,
       'status', r.status, 'itemId', r.item_id, 'ring', r.payload->>'ring', 'quadrant', r.payload->>'quadrant') ORDER BY r.created_at DESC)
       FROM public.technology_requests r WHERE public.feature_allowed('requests', auth.uid()) AND (r.status IN ('pending','needs_info') OR (r.status = 'approved' AND r.published_at IS NULL))), '[]'),
    'ai', coalesce((SELECT jsonb_agg(jsonb_build_object('id', s.id, 'kind', s.kind, 'period', s.period,
       'entries', CASE WHEN s.kind = 'monthly_candidates' THEN coalesce(s.content->'candidates', '[]') ELSE
         coalesce((SELECT jsonb_agg(e) FROM jsonb_array_elements(coalesce(s.content->'reviews', '[]')) e WHERE e->>'action' = 'move'), '[]') END))
       FROM (SELECT DISTINCT ON (kind) * FROM public.ai_suggestions WHERE public.feature_allowed('ai_monthly_review', auth.uid()) AND lang = 'en' AND kind IN ('monthly_candidates','monthly_ring_review')
             ORDER BY kind, created_at DESC) s), '[]'));
END $function$
;

CREATE OR REPLACE FUNCTION public.committee_apply_decision(_id uuid, _expected_revision integer)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _a public.committee_agenda_items; _m public.committee_meetings; _cur public.radar_items;
  _reason text; _res jsonb; _item text; _ev bigint; _slug text;
BEGIN
  PERFORM public.committee_require();
  IF NOT public.can_edit_items(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  SELECT * INTO _a FROM public.committee_agenda_items WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
  IF _a.applied_at IS NOT NULL THEN RAISE EXCEPTION 'already_applied'; END IF;
  IF _a.decision IS NULL OR _a.decision NOT IN ('add','move','remove') THEN RAISE EXCEPTION 'nothing_to_apply'; END IF;
  SELECT * INTO _m FROM public.committee_meetings WHERE id = _a.meeting_id;
  -- Decisions taken by circulation can be applied while their meeting is still at the Agenda stage.
  IF _m.status = 'draft' AND NOT EXISTS (SELECT 1 FROM public.committee_circulations
     WHERE agenda_item_id = _id AND status = 'decided') THEN RAISE EXCEPTION 'meeting_not_held'; END IF;
  _reason := left(format('Committee: %s%s, decision %s: %s', _m.title,
    CASE WHEN _m.period_label <> '' THEN ' (' || _m.period_label || ')' ELSE '' END, left(_a.id::text, 8), _a.rationale), 300);
  IF _a.decision = 'add' THEN
    IF NOT public.can_edit_quadrant(auth.uid(), _a.target_quadrant) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
    _slug := trim(both '-' from regexp_replace(lower(_a.title), '[^a-z0-9]+', '-', 'g'));
    _item := left(coalesce(nullif(_slug, ''), 'tech'), 100) || '-' || substr(md5(gen_random_uuid()::text), 1, 6);
    _res := public.radar_mutate_item('create', jsonb_build_object('id', _item, 'name', _a.title, 'nameAr', '',
      'quadrant', _a.target_quadrant, 'ring', _a.to_ring, 'tags', '[]'::jsonb, 'description', '', 'descriptionAr', '',
      'rationale', _a.rationale, 'rationaleAr', ''), NULL, _reason, 'manage');
  ELSE
    SELECT * INTO _cur FROM public.radar_items WHERE id = _a.item_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'not_on_radar'; END IF;
    IF NOT public.can_edit_quadrant(auth.uid(), _cur.data->>'quadrant') THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
    _item := _cur.id;
    IF _a.decision = 'move' THEN
      IF (_cur.data->>'ring') IS DISTINCT FROM _a.from_ring THEN RAISE EXCEPTION 'ring_changed_since_decision'; END IF;
      _res := public.radar_mutate_item('update', _cur.data || jsonb_build_object('id', _cur.id, 'ring', _a.to_ring), _expected_revision, _reason, 'manage');
    ELSE
      _res := public.radar_mutate_item('delete', jsonb_build_object('id', _item), _expected_revision, _reason, 'manage');
    END IF;
  END IF;
  SELECT id INTO _ev FROM public.radar_change_events WHERE item_id = _item ORDER BY id DESC LIMIT 1;
  UPDATE public.committee_agenda_items SET applied_change_event_id = _ev, applied_at = now(), applied_by = auth.uid(),
    item_id = _item WHERE id = _id;
  PERFORM public.committee_audit('committee.decision_applied', _id::text, _a.decision || ' ' || _item || ' event ' || coalesce(_ev::text, '-'));
  RETURN _ev;
END $function$
;

CREATE OR REPLACE FUNCTION public.committee_assert_ready()
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _n int := public.committee_voting_count(NULL);
BEGIN
  IF _n = 0 THEN RAISE EXCEPTION 'no_voting_members'; END IF;
  IF _n < public.committee_quorum_required(_n) THEN RAISE EXCEPTION 'voting_members_below_quorum'; END IF;
END $function$
;

CREATE OR REPLACE FUNCTION public.committee_attendance_mark(_meeting uuid, _member uuid, _status text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  PERFORM public.committee_require();
  IF _status IS NULL THEN
    IF EXISTS (SELECT 1 FROM public.committee_votes v JOIN public.committee_agenda_items a ON a.id = v.agenda_item_id
               WHERE a.meeting_id = _meeting AND v.member_id = _member) THEN RAISE EXCEPTION 'member_has_votes'; END IF;
    DELETE FROM public.committee_attendance WHERE meeting_id = _meeting AND member_id = _member;
  ELSE
    IF _status NOT IN ('invited','present','absent','apologised') THEN RAISE EXCEPTION 'invalid_status'; END IF;
    IF _status <> 'present' AND EXISTS (SELECT 1 FROM public.committee_votes v JOIN public.committee_agenda_items a ON a.id = v.agenda_item_id
               WHERE a.meeting_id = _meeting AND v.member_id = _member AND a.outcome IS NULL) THEN RAISE EXCEPTION 'member_has_votes'; END IF;
    INSERT INTO public.committee_attendance(meeting_id, member_id, status) VALUES (_meeting, _member, _status)
    ON CONFLICT (meeting_id, member_id) DO UPDATE SET status = EXCLUDED.status;
  END IF;
END $function$
;

CREATE OR REPLACE FUNCTION public.committee_attendance_set(_meeting uuid, _member uuid, _status text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  PERFORM public.committee_require();
  IF _status IS NULL THEN
    DELETE FROM public.committee_attendance WHERE meeting_id = _meeting AND member_id = _member;
  ELSE
    IF _status NOT IN ('present','absent','apologised') THEN RAISE EXCEPTION 'invalid_status'; END IF;
    INSERT INTO public.committee_attendance(meeting_id, member_id, status) VALUES (_meeting, _member, _status)
    ON CONFLICT (meeting_id, member_id) DO UPDATE SET status = EXCLUDED.status;
  END IF;
END $function$
;

CREATE OR REPLACE FUNCTION public.committee_audit(_action text, _target text, _details text, _outcome text DEFAULT 'success'::text)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  INSERT INTO public.admin_activity(user_id, email, action, target, details, source, outcome)
  VALUES (auth.uid(), (SELECT email FROM auth.users WHERE id = auth.uid()), left(_action, 80),
    left(_target, 200), left(_details, 500), 'database', _outcome)
$function$
;

CREATE OR REPLACE FUNCTION public.committee_circulation_cancel(_item uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _c public.committee_circulations; _n int;
BEGIN
  PERFORM public.committee_require();
  SELECT * INTO _c FROM public.committee_circulations WHERE agenda_item_id = _item AND status = 'open' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
  UPDATE public.committee_circulations SET status = 'cancelled', closed_by = auth.uid(), closed_at = now() WHERE id = _c.id;
  -- Votes cast on a cancelled circulation do not carry over to a later session.
  DELETE FROM public.committee_votes WHERE agenda_item_id = _item;
  GET DIAGNOSTICS _n = ROW_COUNT;
  PERFORM public.committee_audit('committee.circulation_cancelled', _item::text, _n || ' vote(s) discarded');
END $function$
;

CREATE OR REPLACE FUNCTION public.committee_circulation_open(_item uuid, _days integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _a public.committee_agenda_items; _status text; _id uuid; _deadline timestamptz; _uids uuid[]; _n int;
BEGIN
  PERFORM public.committee_require();
  IF _days IS NULL OR _days < 1 OR _days > 14 THEN RAISE EXCEPTION 'invalid_deadline'; END IF;
  SELECT * INTO _a FROM public.committee_agenda_items WHERE id = _item FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
  IF _a.outcome IS NOT NULL THEN RAISE EXCEPTION 'already_decided'; END IF;
  IF _a.proposal IS NULL THEN RAISE EXCEPTION 'proposal_required'; END IF;
  SELECT status INTO _status FROM public.committee_meetings WHERE id = _a.meeting_id;
  IF _status NOT IN ('draft','review') THEN RAISE EXCEPTION 'circulation_meeting_stage'; END IF;
  IF EXISTS (SELECT 1 FROM public.committee_circulations WHERE agenda_item_id = _item AND status = 'open') THEN RAISE EXCEPTION 'circulation_open'; END IF;
  IF EXISTS (SELECT 1 FROM public.committee_votes WHERE agenda_item_id = _item) THEN RAISE EXCEPTION 'item_has_votes'; END IF;
  PERFORM public.committee_assert_ready();
  -- Item-level readiness: voting members left after recusals must reach quorum, and only linked members can
  -- vote by circulation, so at least one must be linked.
  _n := public.committee_voting_count(_item);
  IF _n = 0 OR _n < public.committee_quorum_required(_n) THEN RAISE EXCEPTION 'item_below_quorum'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.committee_members m WHERE m.active AND m.role IN ('chair','member')
      AND m.user_id IS NOT NULL AND NOT m.is_sample AND NOT public.committee_member_recused(_item, m.id)) THEN
    RAISE EXCEPTION 'no_linked_voters';
  END IF;
  _deadline := now() + make_interval(days => _days);
  INSERT INTO public.committee_circulations(agenda_item_id, opened_by, deadline) VALUES (_item, auth.uid(), _deadline) RETURNING id INTO _id;
  PERFORM public.committee_audit('committee.circulation_opened', _item::text, 'deadline ' || to_char(_deadline AT TIME ZONE 'Asia/Riyadh', 'YYYY-MM-DD HH24:MI'));
  SELECT array_agg(m.user_id) INTO _uids FROM public.committee_members m
  WHERE m.active AND m.role IN ('chair','member') AND m.user_id IS NOT NULL AND NOT m.is_sample
    AND NOT public.committee_member_recused(_item, m.id);
  PERFORM public.committee_notify(coalesce(_uids, '{}'), 'committee:circulation:' || _id || ':open',
    'Committee vote by circulation: "' || left(_a.title, 120) || '" — vote by ' || to_char(_deadline AT TIME ZONE 'Asia/Riyadh', 'DD Mon YYYY HH24:MI') || ' (Riyadh).',
    'تصويت اللجنة بالتمرير: «' || left(_a.title, 120) || '» — صوّت قبل ' || to_char(_deadline AT TIME ZONE 'Asia/Riyadh', 'YYYY-MM-DD HH24:MI') || ' (توقيت الرياض).');
  RETURN _id;
END $function$
;

CREATE OR REPLACE FUNCTION public.committee_circulation_state(_item uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _c public.committee_circulations; _eligible int; _cast int; _linked int; _lv int; _req int;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.committee_access() THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  SELECT * INTO _c FROM public.committee_circulations WHERE agenda_item_id = _item AND status = 'open';
  IF NOT FOUND THEN RETURN NULL; END IF;
  _eligible := public.committee_voting_count(_item);
  SELECT count(*)::int INTO _cast FROM public.committee_votes v JOIN public.committee_members m ON m.id = v.member_id
  WHERE v.agenda_item_id = _item AND m.active AND m.role IN ('chair','member') AND NOT public.committee_member_recused(_item, m.id);
  SELECT count(*)::int, count(*) FILTER (WHERE EXISTS (SELECT 1 FROM public.committee_votes v
      WHERE v.agenda_item_id = _item AND v.member_id = m.id))::int
    INTO _linked, _lv
  FROM public.committee_members m
  WHERE m.active AND m.role IN ('chair','member') AND m.user_id IS NOT NULL AND NOT m.is_sample
    AND NOT public.committee_member_recused(_item, m.id);
  _req := public.committee_quorum_required(_eligible);
  RETURN jsonb_build_object('id', _c.id, 'openedAt', _c.opened_at, 'deadline', _c.deadline,
    'eligible', _eligible, 'cast', _cast, 'required', _req, 'met', _eligible > 0 AND _cast >= _req,
    'linked', _linked, 'linkedVoted', _lv, 'allVoted', _linked > 0 AND _lv >= _linked,
    'deadlinePassed', now() >= _c.deadline);
END $function$
;

CREATE OR REPLACE FUNCTION public.committee_comment_add(_item uuid, _body text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _r uuid; _email text; _label text;
BEGIN
  PERFORM public.committee_require();
  IF NOT EXISTS (SELECT 1 FROM public.committee_agenda_items WHERE id = _item) THEN RAISE EXCEPTION 'not_found'; END IF;
  IF length(btrim(coalesce(_body, ''))) NOT BETWEEN 1 AND 2000 THEN RAISE EXCEPTION 'comment_length'; END IF;
  SELECT email INTO _email FROM auth.users WHERE id = auth.uid();
  SELECT full_name INTO _label FROM public.committee_members WHERE lower(email) = lower(_email) LIMIT 1;
  INSERT INTO public.committee_comments(agenda_item_id, author_id, author_label, body)
  VALUES (_item, auth.uid(), left(coalesce(_label, split_part(coalesce(_email, ''), '@', 1), ''), 120), btrim(_body))
  RETURNING id INTO _r;
  PERFORM public.committee_audit('committee.comment_added', _item::text, NULL);
  RETURN _r;
END $function$
;

CREATE OR REPLACE FUNCTION public.committee_decision_save(_id uuid, _decision text, _quadrant text, _to_ring text, _rationale text, _vote_note text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  PERFORM public.committee_require();
  RAISE EXCEPTION 'use_item_decision';
END $function$
;

CREATE OR REPLACE FUNCTION public.committee_email_deliverable(_email text, _is_sample boolean)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT NOT coalesce(_is_sample, true) AND btrim(coalesce(_email, '')) <> ''
    AND lower(split_part(btrim(_email), '@', 2)) !~ '(^|\.)invalid$'
$function$
;

CREATE OR REPLACE FUNCTION public.committee_finalized_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _mid uuid; _skip text[] := ARRAY['applied_change_event_id','applied_at','applied_by','item_id'];
BEGIN
  IF TG_TABLE_NAME = 'committee_meetings' THEN
    IF OLD.status = 'finalized' THEN RAISE EXCEPTION 'meeting_finalized'; END IF;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  _mid := CASE WHEN TG_OP = 'DELETE' THEN OLD.meeting_id ELSE NEW.meeting_id END;
  IF EXISTS (SELECT 1 FROM public.committee_meetings WHERE id = _mid AND status = 'finalized')
     OR (TG_OP = 'UPDATE' AND EXISTS (SELECT 1 FROM public.committee_meetings WHERE id = OLD.meeting_id AND status = 'finalized')) THEN
    IF TG_TABLE_NAME = 'committee_agenda_items' AND TG_OP = 'UPDATE'
       AND (to_jsonb(NEW) - _skip) = (to_jsonb(OLD) - _skip) THEN RETURN NEW; END IF;
    IF TG_TABLE_NAME = 'committee_actions' AND TG_OP = 'UPDATE'
       AND current_setting('app.committee_action_status', true) = 'on'
       AND (to_jsonb(NEW) - 'status') = (to_jsonb(OLD) - 'status') THEN RETURN NEW; END IF;
    RAISE EXCEPTION 'meeting_finalized';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $function$
;

CREATE OR REPLACE FUNCTION public.committee_is_manager(_uid uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT _uid IS NOT NULL AND (public.is_active_admin(_uid) OR EXISTS (
    SELECT 1 FROM public.committee_managers m JOIN auth.users u ON u.id = m.user_id
    WHERE m.user_id = _uid AND (u.banned_until IS NULL OR u.banned_until <= now())))
$function$
;

CREATE OR REPLACE FUNCTION public.committee_item_child_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _item uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD.agenda_item_id ELSE NEW.agenda_item_id END;
BEGIN
  IF TG_TABLE_NAME = 'committee_comments' AND TG_OP = 'UPDATE' THEN RAISE EXCEPTION 'comment_immutable'; END IF;
  IF EXISTS (SELECT 1 FROM public.committee_agenda_items a JOIN public.committee_meetings m ON m.id = a.meeting_id
             WHERE a.id = _item AND m.status = 'finalized') THEN
    RAISE EXCEPTION 'meeting_finalized';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $function$
;

CREATE OR REPLACE FUNCTION public.committee_item_decide(_id uuid, _outcome text, _rationale text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  PERFORM public.committee_item_record_decision(_id, _outcome, _rationale, NULL);
END $function$
;

CREATE OR REPLACE FUNCTION public.committee_item_links_set(_id uuid, _links jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _e jsonb; _out jsonb := '[]'::jsonb;
BEGIN
  PERFORM public.committee_require();
  IF NOT EXISTS (SELECT 1 FROM public.committee_agenda_items WHERE id = _id) THEN RAISE EXCEPTION 'not_found'; END IF;
  IF EXISTS (SELECT 1 FROM public.committee_agenda_items a JOIN public.committee_meetings m ON m.id = a.meeting_id
             WHERE a.id = _id AND m.status = 'finalized') THEN RAISE EXCEPTION 'meeting_finalized'; END IF;
  IF jsonb_typeof(coalesce(_links, 'null'::jsonb)) <> 'array' OR jsonb_array_length(_links) > 10 THEN RAISE EXCEPTION 'invalid_links'; END IF;
  FOR _e IN SELECT * FROM jsonb_array_elements(_links) LOOP
    IF jsonb_typeof(_e) <> 'object' OR length(btrim(coalesce(_e->>'title', ''))) NOT BETWEEN 1 AND 120
       OR length(coalesce(_e->>'url', '')) > 500
       OR coalesce(_e->>'url', '') !~ '^https://[^[:space:]"<>@/]+(/[^[:space:]"<>]*)?$' THEN
      RAISE EXCEPTION 'invalid_links';
    END IF;
    _out := _out || jsonb_build_array(jsonb_build_object('title', btrim(_e->>'title'), 'url', _e->>'url'));
  END LOOP;
  UPDATE public.committee_agenda_items SET attachments = _out WHERE id = _id;
  PERFORM public.committee_audit('committee.links_saved', _id::text, jsonb_array_length(_out)::text);
END $function$
;

CREATE OR REPLACE FUNCTION public.committee_item_propose(_id uuid, _proposal text, _quadrant text, _ring text, _note text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _a public.committee_agenda_items; _cur jsonb;
BEGIN
  PERFORM public.committee_require();
  SELECT * INTO _a FROM public.committee_agenda_items WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
  IF EXISTS (SELECT 1 FROM public.committee_meetings WHERE id = _a.meeting_id AND status = 'finalized') THEN RAISE EXCEPTION 'meeting_finalized'; END IF;
  IF _a.outcome IS NOT NULL OR _a.applied_at IS NOT NULL THEN RAISE EXCEPTION 'already_decided'; END IF;
  IF length(coalesce(_note, '')) > 2000 THEN RAISE EXCEPTION 'note_too_long'; END IF;
  IF _proposal = 'add' THEN
    IF _a.item_id IS NOT NULL THEN RAISE EXCEPTION 'already_on_radar'; END IF;
    IF NOT public.committee_valid_quadrant(_quadrant) THEN RAISE EXCEPTION 'invalid_quadrant'; END IF;
    IF public.ring_rank(_ring) IS NULL THEN RAISE EXCEPTION 'invalid_ring'; END IF;
  ELSIF _proposal IN ('move','remove') THEN
    SELECT data INTO _cur FROM public.radar_items WHERE id = _a.item_id;
    IF _cur IS NULL THEN RAISE EXCEPTION 'not_on_radar'; END IF;
    IF _proposal = 'move' AND (public.ring_rank(_ring) IS NULL OR _ring = _cur->>'ring') THEN RAISE EXCEPTION 'invalid_ring'; END IF;
  ELSIF _proposal IS NOT NULL AND _proposal <> 'keep' THEN
    RAISE EXCEPTION 'invalid_proposal';
  END IF;
  UPDATE public.committee_agenda_items SET proposal = _proposal,
    proposal_quadrant = CASE WHEN _proposal = 'add' THEN _quadrant END,
    proposal_ring = CASE WHEN _proposal IN ('add','move') THEN _ring END,
    proposal_note = btrim(coalesce(_note, ''))
  WHERE id = _id;
  PERFORM public.committee_audit('committee.proposal_saved', _id::text, coalesce(_proposal, 'cleared'));
END $function$
;

CREATE OR REPLACE FUNCTION public.committee_item_record_decision(_id uuid, _outcome text, _rationale text, _override_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _a public.committee_agenda_items; _status text; _q jsonb; _vr jsonb; _res text; _needs boolean;
  _cur jsonb; _from text; _decision text; _tally text; _ov text := btrim(coalesce(_override_reason, ''));
  _circ uuid;
BEGIN
  PERFORM public.committee_require();
  SELECT * INTO _a FROM public.committee_agenda_items WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
  IF _a.applied_at IS NOT NULL THEN RAISE EXCEPTION 'already_applied'; END IF;
  SELECT status INTO _status FROM public.committee_meetings WHERE id = _a.meeting_id;
  IF _status <> 'held' THEN
    SELECT id INTO _circ FROM public.committee_circulations WHERE agenda_item_id = _id AND status = 'open' FOR UPDATE;
    IF _circ IS NULL THEN RAISE EXCEPTION 'meeting_not_in_session'; END IF;
    IF _outcome IS NULL THEN RAISE EXCEPTION 'invalid_decision'; END IF;
  END IF;
  IF _outcome IS NULL THEN
    UPDATE public.committee_agenda_items SET outcome = NULL, decision = NULL, target_quadrant = NULL, from_ring = NULL,
      to_ring = NULL, decided_by = NULL, decided_at = NULL, vote_result = NULL, override_reason = NULL WHERE id = _id;
    DELETE FROM public.committee_recusals WHERE agenda_item_id = _id AND kind = 'requester';
    -- A cleared decision is no longer a circulation result (it can then only be decided in session).
    UPDATE public.committee_circulations SET status = 'cancelled', closed_by = auth.uid(), closed_at = now()
    WHERE agenda_item_id = _id AND status = 'decided';
    PERFORM public.committee_audit('committee.decision_saved', _id::text, 'cleared');
    RETURN jsonb_build_object('cleared', true);
  END IF;
  IF _outcome NOT IN ('approved','rejected','deferred','changes_requested') THEN RAISE EXCEPTION 'invalid_decision'; END IF;
  IF length(btrim(coalesce(_rationale, ''))) < 3 THEN RAISE EXCEPTION 'rationale_required'; END IF;
  IF length(_rationale) > 2000 THEN RAISE EXCEPTION 'rationale_too_long'; END IF;
  IF _circ IS NULL THEN
    _q := public.committee_quorum_state(_a.meeting_id, _id);
    IF NOT (_q->>'met')::boolean THEN RAISE EXCEPTION 'quorum_not_met'; END IF;
  ELSE
    _q := public.committee_circulation_state(_id);
    IF NOT ((_q->>'deadlinePassed')::boolean OR (_q->>'allVoted')::boolean) THEN RAISE EXCEPTION 'circulation_still_open'; END IF;
    IF NOT (_q->>'met')::boolean THEN RAISE EXCEPTION 'quorum_not_met'; END IF;
  END IF;
  _vr := public.committee_vote_result(_id);
  _res := _vr->>'result';
  _needs := (_outcome = 'approved' AND _res <> 'passed') OR (_outcome = 'rejected' AND _res = 'passed');
  IF _needs AND length(_ov) < 10 THEN RAISE EXCEPTION 'override_required'; END IF;
  IF length(_ov) > 2000 THEN RAISE EXCEPTION 'override_too_long'; END IF;
  IF _outcome = 'approved' THEN
    IF _a.proposal IS NULL THEN RAISE EXCEPTION 'proposal_required'; END IF;
    IF _a.proposal = 'add' THEN
      IF _a.item_id IS NOT NULL THEN RAISE EXCEPTION 'already_on_radar'; END IF;
      IF NOT public.committee_valid_quadrant(_a.proposal_quadrant) OR public.ring_rank(_a.proposal_ring) IS NULL THEN RAISE EXCEPTION 'invalid_proposal'; END IF;
    ELSIF _a.proposal IN ('move','remove') THEN
      SELECT data INTO _cur FROM public.radar_items WHERE id = _a.item_id;
      IF _cur IS NULL THEN RAISE EXCEPTION 'not_on_radar'; END IF;
      _from := _cur->>'ring';
      IF _a.proposal = 'move' AND _a.proposal_ring = _from THEN RAISE EXCEPTION 'ring_changed_since_decision'; END IF;
    END IF;
    _decision := CASE _a.proposal WHEN 'keep' THEN 'no_change' ELSE _a.proposal END;
  ELSIF _outcome = 'rejected' THEN
    _decision := 'no_change';
  ELSE
    _decision := 'defer';
  END IF;
  -- Freeze the automatic requester recusals so the record does not change if accounts are relinked later.
  INSERT INTO public.committee_recusals(agenda_item_id, member_id, kind, reason, declared_by)
  SELECT _id, m.id, 'requester', '', auth.uid() FROM public.committee_members m
  WHERE public.committee_member_is_requester(_id, m.id)
  ON CONFLICT (agenda_item_id, member_id) DO NOTHING;
  _tally := format('For %s · Against %s · Abstain %s', _vr->>'for', _vr->>'against', _vr->>'abstain')
    || CASE WHEN _circ IS NOT NULL THEN ' · by circulation' ELSE '' END;
  UPDATE public.committee_agenda_items SET outcome = _outcome, decision = _decision,
    target_quadrant = CASE WHEN _decision = 'add' THEN _a.proposal_quadrant END,
    from_ring = CASE WHEN _decision IN ('move','remove') THEN _from END,
    to_ring = CASE WHEN _decision IN ('add','move') THEN _a.proposal_ring END,
    rationale = btrim(_rationale), vote_note = left(_tally, 500), vote_result = _res,
    override_reason = CASE WHEN _needs THEN _ov END,
    decided_by = auth.uid(), decided_at = now()
  WHERE id = _id;
  IF _circ IS NOT NULL THEN
    UPDATE public.committee_circulations SET status = 'decided', closed_by = auth.uid(), closed_at = now() WHERE id = _circ;
    PERFORM public.committee_audit('committee.circulation_decided', _id::text, _outcome);
  END IF;
  PERFORM public.committee_audit('committee.decision_saved', _id::text,
    _outcome || ' (' || _decision || ') vote=' || _res || CASE WHEN _needs THEN ' override' ELSE '' END);
  IF _needs THEN PERFORM public.committee_audit('committee.decision_override', _id::text, left(_ov, 500)); END IF;
  RETURN jsonb_build_object('result', _res, 'override', _needs, 'quorum', _q, 'votes', _vr);
END $function$
;

CREATE OR REPLACE FUNCTION public.committee_item_recusals(_items uuid[])
 RETURNS TABLE(agenda_item_id uuid, member_id uuid, kind text, reason text, declared_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF NOT public.committee_access() THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  RETURN QUERY
    SELECT r.agenda_item_id, r.member_id, r.kind, r.reason, r.declared_at
    FROM public.committee_recusals r WHERE r.agenda_item_id = ANY(_items)
    UNION ALL
    SELECT a.id, m.id, 'requester'::text, ''::text, NULL::timestamptz
    FROM public.committee_agenda_items a
    JOIN public.technology_requests t ON a.source_kind = 'request' AND t.id::text = a.source_ref
    JOIN public.committee_members m ON m.user_id IS NOT NULL AND m.user_id = t.user_id
    WHERE a.id = ANY(_items) AND a.outcome IS NULL
      AND NOT EXISTS (SELECT 1 FROM public.committee_recusals r2 WHERE r2.agenda_item_id = a.id AND r2.member_id = m.id);
END $function$
;

CREATE OR REPLACE FUNCTION public.committee_latest_decision(_item text)
 RETURNS TABLE(decision text, from_ring text, to_ring text, target_quadrant text, rationale text, meeting_title text, meets_at timestamp with time zone, applied boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_role_holder(auth.uid())
     OR NOT public.feature_allowed('governance_committee', auth.uid()) THEN RETURN; END IF;
  RETURN QUERY
    SELECT a.decision, a.from_ring, a.to_ring, a.target_quadrant, a.rationale, m.title, m.meets_at,
      a.applied_at IS NOT NULL
    FROM public.committee_agenda_items a JOIN public.committee_meetings m ON m.id = a.meeting_id
    WHERE m.status = 'finalized' AND a.item_id = _item AND a.decision IS NOT NULL
    ORDER BY m.meets_at DESC, a.decided_at DESC NULLS LAST LIMIT 1;
END $function$
;

CREATE OR REPLACE FUNCTION public.committee_manager_set(_user uuid, _grant boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  PERFORM public.feature_require('governance_committee', auth.uid());
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = _user) THEN RAISE EXCEPTION 'user_not_found'; END IF;
  IF _grant THEN
    INSERT INTO public.committee_managers(user_id, granted_by) VALUES (_user, auth.uid()) ON CONFLICT (user_id) DO NOTHING;
  ELSE
    DELETE FROM public.committee_managers WHERE user_id = _user;
  END IF;
  PERFORM public.committee_audit(CASE WHEN _grant THEN 'committee.manager_granted' ELSE 'committee.manager_revoked' END, _user::text, NULL);
END $function$
;

CREATE OR REPLACE FUNCTION public.committee_managers_list()
 RETURNS TABLE(user_id uuid, email text, granted_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  RETURN QUERY SELECT m.user_id, u.email::text, m.granted_at FROM public.committee_managers m
    JOIN auth.users u ON u.id = m.user_id ORDER BY u.email;
END $function$
;

CREATE OR REPLACE FUNCTION public.committee_meeting_advance(_id uuid, _to text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _cur text;
BEGIN
  PERFORM public.committee_require();
  SELECT status INTO _cur FROM public.committee_meetings WHERE id = _id FOR UPDATE;
  IF _cur IS NULL THEN RAISE EXCEPTION 'not_found'; END IF;
  IF NOT ((_cur = 'draft' AND _to = 'review') OR (_cur = 'review' AND _to IN ('draft','held'))
          OR (_cur = 'held' AND _to IN ('review','finalized'))) THEN
    RAISE EXCEPTION 'invalid_status_change';
  END IF;
  IF _to = 'review' AND _cur = 'draft' AND NOT EXISTS (SELECT 1 FROM public.committee_agenda_items WHERE meeting_id = _id) THEN
    RAISE EXCEPTION 'agenda_empty';
  END IF;
  IF _to = 'held' THEN
    PERFORM public.committee_assert_ready();
    IF EXISTS (SELECT 1 FROM public.committee_circulations c JOIN public.committee_agenda_items a ON a.id = c.agenda_item_id
               WHERE a.meeting_id = _id AND c.status = 'open') THEN RAISE EXCEPTION 'circulation_open'; END IF;
  END IF;
  IF _to = 'finalized' AND EXISTS (SELECT 1 FROM public.committee_agenda_items WHERE meeting_id = _id AND outcome IS NULL) THEN
    RAISE EXCEPTION 'undecided_agenda_items';
  END IF;
  UPDATE public.committee_meetings SET status = _to, updated_at = now(),
    finalized_at = CASE WHEN _to = 'finalized' THEN now() END,
    finalized_by = CASE WHEN _to = 'finalized' THEN auth.uid() END
  WHERE id = _id;
  PERFORM public.committee_audit('committee.meeting_' || _to, _id::text, _cur || ' -> ' || _to);
END $function$
;

CREATE OR REPLACE FUNCTION public.committee_meeting_create(_title text, _meets_at timestamp with time zone, _location text, _period text, _members uuid[])
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _r uuid;
BEGIN
  PERFORM public.committee_require();
  IF coalesce(btrim(_title), '') = '' OR _meets_at IS NULL THEN RAISE EXCEPTION 'title_and_date_required'; END IF;
  IF coalesce(cardinality(_members), 0) > 100 THEN RAISE EXCEPTION 'too_many_members'; END IF;
  INSERT INTO public.committee_meetings(title, meets_at, location, period_label, created_by)
  VALUES (left(btrim(_title), 200), _meets_at, left(btrim(coalesce(_location, '')), 300), left(btrim(coalesce(_period, '')), 40), auth.uid())
  RETURNING id INTO _r;
  INSERT INTO public.committee_attendance(meeting_id, member_id, status)
  SELECT _r, m.id, 'invited' FROM public.committee_members m WHERE m.id = ANY(coalesce(_members, '{}')) AND m.active
  ON CONFLICT DO NOTHING;
  PERFORM public.committee_audit('committee.meeting_saved', _r::text, 'created');
  RETURN _r;
END $function$
;

CREATE OR REPLACE FUNCTION public.committee_meeting_delete(_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  PERFORM public.committee_require();
  IF NOT EXISTS (SELECT 1 FROM public.committee_meetings WHERE id = _id AND status = 'draft') THEN RAISE EXCEPTION 'only_draft_meetings_can_be_deleted'; END IF;
  DELETE FROM public.committee_meetings WHERE id = _id;
  PERFORM public.committee_audit('committee.meeting_deleted', _id::text, NULL);
END $function$
;

CREATE OR REPLACE FUNCTION public.committee_meeting_pack(_meeting uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _m public.committee_meetings; _mgr boolean := public.committee_access(); _mpi int;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  IF NOT _mgr AND NOT (public.feature_allowed('governance_committee', auth.uid()) AND public.is_not_suspended(auth.uid())
                       AND public.committee_my_member() IS NOT NULL) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO _m FROM public.committee_meetings WHERE id = _meeting;
  IF NOT FOUND OR (NOT _mgr AND _m.status = 'draft') THEN
    IF _mgr THEN RAISE EXCEPTION 'not_found'; END IF;
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  SELECT minutes_per_item INTO _mpi FROM public.committee_settings WHERE id = 1;
  RETURN jsonb_build_object(
    'meeting', jsonb_build_object('id', _m.id, 'title', _m.title, 'meetsAt', _m.meets_at, 'location', _m.location,
      'periodLabel', _m.period_label, 'status', _m.status),
    'manager', _mgr,
    'minutesPerItem', coalesce(_mpi, 10),
    'items', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'id', a.id, 'sort', a.sort, 'title', a.title, 'sourceKind', a.source_kind,
        'requestId', CASE WHEN a.source_kind = 'request' THEN a.source_ref END,
        'itemId', a.item_id, 'proposal', a.proposal, 'proposalQuadrant', a.proposal_quadrant,
        'proposalRing', a.proposal_ring, 'proposalNote', left(a.proposal_note, 2000),
        'links', coalesce(a.attachments, '[]'::jsonb),
        'currentRing', ri.data->>'ring', 'currentQuadrant', ri.data->>'quadrant',
        'assessment', (SELECT jsonb_build_object('score', t.weighted_score, 'summary', left(coalesce(t.rationale, ''), 1500),
            'updatedAt', t.updated_at)
          FROM public.tech_assessments t WHERE a.item_id IS NOT NULL AND t.item_id = a.item_id AND t.status = 'approved'
          ORDER BY t.updated_at DESC LIMIT 1),
        'previous', coalesce((SELECT jsonb_agg(p.x ORDER BY p.at DESC) FROM (
            SELECT coalesce(pa.decided_at, pm.meets_at) AS at, jsonb_build_object('meetingTitle', pm.title,
              'decidedOn', (coalesce(pa.decided_at, pm.meets_at) AT TIME ZONE 'Asia/Riyadh')::date,
              'outcome', pa.outcome, 'decision', pa.decision, 'fromRing', pa.from_ring, 'toRing', pa.to_ring,
              'rationale', left(pa.rationale, 600)) AS x
            FROM public.committee_agenda_items pa JOIN public.committee_meetings pm ON pm.id = pa.meeting_id
            WHERE a.item_id IS NOT NULL AND pa.item_id = a.item_id AND pa.id <> a.id AND pm.status = 'finalized'
              AND pa.outcome IS NOT NULL
            ORDER BY coalesce(pa.decided_at, pm.meets_at) DESC LIMIT 5) p), '[]'::jsonb)
      ) ORDER BY a.sort, a.created_at)
      FROM public.committee_agenda_items a LEFT JOIN public.radar_items ri ON ri.id = a.item_id
      WHERE a.meeting_id = _m.id), '[]'::jsonb));
END $function$
;

CREATE OR REPLACE FUNCTION public.committee_meeting_prefs_save(_pack_days integer, _minutes_per_item integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  PERFORM public.committee_require();
  IF _pack_days IS NULL OR _pack_days < 0 OR _pack_days > 30 THEN RAISE EXCEPTION 'invalid_pack_days'; END IF;
  IF _minutes_per_item IS NULL OR _minutes_per_item < 1 OR _minutes_per_item > 120 THEN RAISE EXCEPTION 'invalid_minutes_per_item'; END IF;
  INSERT INTO public.committee_settings(id, pack_days, minutes_per_item, updated_by)
  VALUES (1, _pack_days, _minutes_per_item, auth.uid())
  ON CONFLICT (id) DO UPDATE SET pack_days = EXCLUDED.pack_days, minutes_per_item = EXCLUDED.minutes_per_item,
    updated_at = now(), updated_by = auth.uid();
  PERFORM public.committee_audit('committee.meeting_prefs_saved', 'committee_settings',
    'pack_days=' || _pack_days || ' minutes_per_item=' || _minutes_per_item);
END $function$
;

CREATE OR REPLACE FUNCTION public.committee_meeting_save(_id uuid, _title text, _meets_at timestamp with time zone, _location text, _period text, _summary text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _r uuid;
BEGIN
  PERFORM public.committee_require();
  IF coalesce(btrim(_title), '') = '' OR _meets_at IS NULL THEN RAISE EXCEPTION 'title_and_date_required'; END IF;
  IF _id IS NULL THEN
    INSERT INTO public.committee_meetings(title, meets_at, location, period_label, summary, created_by)
    VALUES (btrim(_title), _meets_at, btrim(coalesce(_location, '')), btrim(coalesce(_period, '')), coalesce(_summary, ''), auth.uid()) RETURNING id INTO _r;
  ELSE
    UPDATE public.committee_meetings SET title = btrim(_title), meets_at = _meets_at, location = btrim(coalesce(_location, '')),
      period_label = btrim(coalesce(_period, '')), summary = coalesce(_summary, ''), updated_at = now()
    WHERE id = _id RETURNING id INTO _r;
    IF _r IS NULL THEN RAISE EXCEPTION 'not_found'; END IF;
  END IF;
  PERFORM public.committee_audit('committee.meeting_saved', _r::text, NULL);
  RETURN _r;
END $function$
;

CREATE OR REPLACE FUNCTION public.committee_meeting_set_status(_id uuid, _status text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _cur text;
BEGIN
  PERFORM public.committee_require();
  SELECT status INTO _cur FROM public.committee_meetings WHERE id = _id FOR UPDATE;
  IF _cur IS NULL THEN RAISE EXCEPTION 'not_found'; END IF;
  IF NOT ((_cur = 'draft' AND _status = 'held') OR (_cur = 'held' AND _status IN ('draft','finalized'))) THEN
    RAISE EXCEPTION 'invalid_status_change';
  END IF;
  IF _status = 'held' THEN
    PERFORM public.committee_assert_ready();
    IF EXISTS (SELECT 1 FROM public.committee_circulations c JOIN public.committee_agenda_items a ON a.id = c.agenda_item_id
               WHERE a.meeting_id = _id AND c.status = 'open') THEN RAISE EXCEPTION 'circulation_open'; END IF;
  END IF;
  IF _status = 'finalized' AND EXISTS (SELECT 1 FROM public.committee_agenda_items WHERE meeting_id = _id AND decision IS NULL) THEN
    RAISE EXCEPTION 'undecided_agenda_items';
  END IF;
  UPDATE public.committee_meetings SET status = _status, updated_at = now(),
    finalized_at = CASE WHEN _status = 'finalized' THEN now() END,
    finalized_by = CASE WHEN _status = 'finalized' THEN auth.uid() END
  WHERE id = _id;
  PERFORM public.committee_audit('committee.meeting_' || _status, _id::text, NULL);
END $function$
;

CREATE OR REPLACE FUNCTION public.committee_member_is_requester(_item uuid, _member uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.committee_agenda_items a
    JOIN public.technology_requests t ON t.id::text = a.source_ref
    JOIN public.committee_members m ON m.id = _member AND m.user_id IS NOT NULL AND m.user_id = t.user_id
    WHERE a.id = _item AND a.source_kind = 'request')
$function$
;

CREATE OR REPLACE FUNCTION public.committee_member_link(_member uuid, _user uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _m public.committee_members;
BEGIN
  PERFORM public.committee_require();
  IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  SELECT * INTO _m FROM public.committee_members WHERE id = _member FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
  IF _user IS NOT NULL THEN
    IF _m.is_sample THEN RAISE EXCEPTION 'sample_cannot_link'; END IF;
    IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = _user) OR NOT public.is_not_suspended(_user) THEN RAISE EXCEPTION 'invalid_user'; END IF;
    IF EXISTS (SELECT 1 FROM public.committee_members WHERE user_id = _user AND id <> _member) THEN RAISE EXCEPTION 'user_already_linked'; END IF;
  END IF;
  UPDATE public.committee_members SET user_id = _user, updated_at = now(), updated_by = auth.uid() WHERE id = _member;
  PERFORM public.committee_audit('committee.member_linked', _member::text,
    CASE WHEN _user IS NULL THEN 'unlinked' ELSE 'linked to ' || _user::text END);
END $function$
;

CREATE OR REPLACE FUNCTION public.committee_member_recused(_item uuid, _member uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.committee_recusals r WHERE r.agenda_item_id = _item AND r.member_id = _member)
    OR public.committee_member_is_requester(_item, _member)
$function$
;

CREATE OR REPLACE FUNCTION public.committee_member_save(_id uuid, _full_name text, _job_title text, _email text, _active boolean)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _r uuid;
BEGIN
  PERFORM public.committee_require();
  IF coalesce(btrim(_email), '') !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN RAISE EXCEPTION 'invalid_email'; END IF;
  IF coalesce(btrim(_full_name), '') = '' THEN RAISE EXCEPTION 'name_required'; END IF;
  IF EXISTS (SELECT 1 FROM public.committee_members WHERE lower(email) = lower(btrim(_email)) AND id IS DISTINCT FROM _id) THEN RAISE EXCEPTION 'email_in_use'; END IF;
  IF _id IS NULL THEN
    INSERT INTO public.committee_members(full_name, job_title, email, active, updated_by)
    VALUES (btrim(_full_name), btrim(coalesce(_job_title, '')), btrim(_email), coalesce(_active, true), auth.uid()) RETURNING id INTO _r;
  ELSE
    UPDATE public.committee_members SET full_name = btrim(_full_name), job_title = btrim(coalesce(_job_title, '')),
      email = btrim(_email), active = coalesce(_active, true), updated_at = now(), updated_by = auth.uid()
    WHERE id = _id RETURNING id INTO _r;
    IF _r IS NULL THEN RAISE EXCEPTION 'not_found'; END IF;
  END IF;
  PERFORM public.committee_audit('committee.member_saved', _r::text, NULL);
  RETURN _r;
END $function$
;

CREATE OR REPLACE FUNCTION public.committee_member_upsert(_id uuid, _full_name text, _job_title text, _email text, _active boolean, _role text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _r uuid; _e text := btrim(coalesce(_email, ''));
BEGIN
  PERFORM public.committee_require();
  IF coalesce(_role, '') NOT IN ('chair','member','observer','secretary') THEN RAISE EXCEPTION 'invalid_role'; END IF;
  IF _e <> '' AND (length(_e) > 254 OR _e !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$') THEN RAISE EXCEPTION 'invalid_email'; END IF;
  IF coalesce(btrim(_full_name), '') = '' OR length(btrim(_full_name)) > 120 THEN RAISE EXCEPTION 'name_required'; END IF;
  IF length(btrim(coalesce(_job_title, ''))) > 120 THEN RAISE EXCEPTION 'job_title_too_long'; END IF;
  IF _e <> '' AND EXISTS (SELECT 1 FROM public.committee_members WHERE lower(email) = lower(_e) AND id IS DISTINCT FROM _id) THEN RAISE EXCEPTION 'email_in_use'; END IF;
  IF _id IS NULL THEN
    INSERT INTO public.committee_members(full_name, job_title, email, active, role, updated_by)
    VALUES (btrim(_full_name), btrim(coalesce(_job_title, '')), _e, coalesce(_active, true), _role, auth.uid()) RETURNING id INTO _r;
  ELSE
    UPDATE public.committee_members SET full_name = btrim(_full_name), job_title = btrim(coalesce(_job_title, '')),
      email = _e, active = coalesce(_active, true), role = _role, updated_at = now(), updated_by = auth.uid()
    WHERE id = _id RETURNING id INTO _r;
    IF _r IS NULL THEN RAISE EXCEPTION 'not_found'; END IF;
  END IF;
  PERFORM public.committee_audit('committee.member_saved', _r::text, _role);
  RETURN _r;
END $function$
;

CREATE OR REPLACE FUNCTION public.committee_minutes_save(_meeting uuid, _en text, _ar text)
 RETURNS timestamp with time zone
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _status text; _at timestamptz := now();
BEGIN
  PERFORM public.committee_require();
  SELECT status INTO _status FROM public.committee_meetings WHERE id = _meeting FOR UPDATE;
  IF _status IS NULL THEN RAISE EXCEPTION 'not_found'; END IF;
  IF _status = 'finalized' THEN RAISE EXCEPTION 'meeting_finalized'; END IF;
  IF _status <> 'held' THEN RAISE EXCEPTION 'minutes_session_only'; END IF;
  IF length(coalesce(_en, '')) > 20000 OR length(coalesce(_ar, '')) > 20000 THEN RAISE EXCEPTION 'minutes_too_long'; END IF;
  INSERT INTO public.committee_minutes(meeting_id, body_en, body_ar, updated_by, updated_at)
  VALUES (_meeting, coalesce(_en, ''), coalesce(_ar, ''), auth.uid(), _at)
  ON CONFLICT (meeting_id) DO UPDATE SET body_en = EXCLUDED.body_en, body_ar = EXCLUDED.body_ar,
    updated_by = EXCLUDED.updated_by, updated_at = EXCLUDED.updated_at;
  PERFORM public.committee_audit('committee.minutes_saved', _meeting::text,
    'en=' || length(coalesce(_en, '')) || ' ar=' || length(coalesce(_ar, '')));
  RETURN _at;
END $function$
;

CREATE OR REPLACE FUNCTION public.committee_mom_send_begin(_meeting uuid)
 RETURNS TABLE(member_id uuid, full_name text, email text, active boolean, attendance text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  PERFORM public.committee_require();
  IF NOT EXISTS (SELECT 1 FROM public.committee_meetings WHERE id = _meeting) THEN RAISE EXCEPTION 'not_found'; END IF;
  IF (SELECT status FROM public.committee_meetings WHERE id = _meeting) <> 'finalized' THEN RAISE EXCEPTION 'meeting_not_finalized'; END IF;
  IF NOT coalesce((SELECT s.email_released FROM public.committee_settings s WHERE s.id = 1), false) THEN
    RAISE EXCEPTION 'email_held';
  END IF;
  IF (SELECT count(*) FROM public.admin_activity WHERE action = 'committee.mom_send' AND target = _meeting::text
      AND created_at > now() - interval '1 hour') >= 3
     OR (SELECT count(*) FROM public.admin_activity WHERE action = 'committee.mom_send' AND user_id = auth.uid()
      AND created_at > now() - interval '1 day') >= 10 THEN
    RAISE EXCEPTION 'rate_limited';
  END IF;
  PERFORM public.committee_audit('committee.mom_send', _meeting::text, 'started');
  RETURN QUERY SELECT m.id, m.full_name, m.email, m.active, a.status FROM public.committee_attendance a
    JOIN public.committee_members m ON m.id = a.member_id
    WHERE a.meeting_id = _meeting AND public.committee_email_deliverable(m.email, m.is_sample);
END $function$
;

CREATE OR REPLACE FUNCTION public.committee_mom_send_finish(_meeting uuid, _recipients integer, _ok boolean, _code text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  PERFORM public.committee_require();
  PERFORM public.committee_audit('committee.mom_sent', _meeting::text,
    format('recipients=%s code=%s', greatest(coalesce(_recipients, 0), 0), left(regexp_replace(coalesce(_code, ''), '[^A-Za-z0-9_.-]', '', 'g'), 40)),
    CASE WHEN _ok THEN 'success' ELSE 'failed' END);
END $function$
;

CREATE OR REPLACE FUNCTION public.committee_my_ballot()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _m public.committee_members;
BEGIN
  IF auth.uid() IS NULL OR NOT public.feature_allowed('governance_committee', auth.uid()) OR NOT public.is_not_suspended(auth.uid()) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO _m FROM public.committee_members WHERE id = public.committee_my_member();
  IF NOT FOUND THEN RETURN jsonb_build_object('member', NULL, 'items', '[]'::jsonb, 'actions', '[]'::jsonb); END IF;
  RETURN jsonb_build_object(
    'member', jsonb_build_object('id', _m.id, 'fullName', _m.full_name, 'role', _m.role),
    'items', coalesce((SELECT jsonb_agg(x ORDER BY x->>'meetsAt', (x->>'sort')::int) FROM (
      SELECT jsonb_build_object('id', a.id, 'title', a.title, 'sort', a.sort, 'meetingId', mt.id, 'meetingTitle', mt.title,
        'meetsAt', mt.meets_at, 'meetingStatus', mt.status, 'proposal', a.proposal, 'proposalRing', a.proposal_ring,
        'proposalQuadrant', a.proposal_quadrant, 'proposalNote', left(a.proposal_note, 2000), 'currentRing', ri.data->>'ring',
        'mode', CASE WHEN mt.status = 'held' THEN 'session' WHEN c.id IS NOT NULL THEN 'circulation' ELSE 'upcoming' END,
        'deadline', c.deadline,
        'present', EXISTS (SELECT 1 FROM public.committee_attendance at WHERE at.meeting_id = mt.id AND at.member_id = _m.id AND at.status = 'present'),
        'myVote', v.vote, 'castBy', v.cast_by,
        'requester', public.committee_member_is_requester(a.id, _m.id),
        'declared', (SELECT r.reason FROM public.committee_recusals r WHERE r.agenda_item_id = a.id AND r.member_id = _m.id AND r.kind = 'declared')) AS x
      FROM public.committee_agenda_items a
      JOIN public.committee_meetings mt ON mt.id = a.meeting_id
      LEFT JOIN public.committee_circulations c ON c.agenda_item_id = a.id AND c.status = 'open' AND c.deadline > now()
      LEFT JOIN public.committee_votes v ON v.agenda_item_id = a.id AND v.member_id = _m.id
      LEFT JOIN public.radar_items ri ON ri.id = a.item_id
      WHERE a.outcome IS NULL AND (mt.status IN ('review','held') OR (mt.status = 'draft' AND c.id IS NOT NULL))) s),
      '[]'::jsonb),
    'actions', coalesce((SELECT jsonb_agg(jsonb_build_object('id', ac.id, 'description', ac.description, 'dueDate', ac.due_date,
        'status', ac.status, 'meetingTitle', mt.title) ORDER BY ac.due_date NULLS LAST)
      FROM public.committee_actions ac JOIN public.committee_meetings mt ON mt.id = ac.meeting_id
      WHERE ac.owner_member_id = _m.id AND ac.status <> 'done'), '[]'::jsonb));
END $function$
;

CREATE OR REPLACE FUNCTION public.committee_my_member()
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT id FROM public.committee_members
  WHERE auth.uid() IS NOT NULL AND user_id = auth.uid() AND active AND NOT is_sample
$function$
;

CREATE OR REPLACE FUNCTION public.committee_notify(_uids uuid[], _key text, _en text, _ar text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _ids uuid[];
BEGIN
  IF NOT coalesce((SELECT notices_released FROM public.committee_settings WHERE id = 1), false) THEN RETURN 0; END IF;
  IF NOT public.feature_enabled('governance_committee') THEN RETURN 0; END IF;
  SELECT array_agg(DISTINCT m.user_id) INTO _ids
  FROM public.committee_members m JOIN auth.users u ON u.id = m.user_id
  WHERE m.user_id = ANY(_uids) AND m.active AND NOT m.is_sample AND public.is_not_suspended(m.user_id)
    AND btrim(coalesce(u.email, '')) <> '' AND lower(split_part(btrim(u.email), '@', 2)) !~ '(^|\.)invalid$';
  IF _ids IS NULL THEN RETURN 0; END IF;
  PERFORM public.notify_users(_ids, _key, 'committee', NULL, _en, _ar);
  UPDATE public.notification_outbox SET payload = payload || jsonb_build_object('title_ar', left(_ar, 300)) WHERE event_key = _key;
  UPDATE public.notifications SET title_ar = left(_ar, 300) WHERE dedupe_key = _key AND user_id = ANY(_ids);
  RETURN cardinality(_ids);
END $function$
;

CREATE OR REPLACE FUNCTION public.committee_pack_email_claim(_now timestamp with time zone DEFAULT now())
 RETURNS TABLE(meeting_id uuid, title text, meets_at timestamp with time zone, location text, emails text[])
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _pd int; _m record; _to text[];
BEGIN
  IF NOT public.feature_enabled('governance_committee') THEN RETURN; END IF;
  IF NOT coalesce((SELECT s.email_released FROM public.committee_settings s WHERE s.id = 1), false) THEN RETURN; END IF;
  SELECT s.pack_days INTO _pd FROM public.committee_settings s WHERE s.id = 1;
  IF coalesce(_pd, 3) <= 0 THEN RETURN; END IF;
  FOR _m IN SELECT mt.id, mt.title, mt.meets_at, mt.location FROM public.committee_meetings mt
    WHERE mt.status = 'review' AND mt.meets_at > _now AND mt.meets_at <= _now + make_interval(days => coalesce(_pd, 3)) LOOP
    SELECT array_agg(DISTINCT lower(btrim(mb.email))) INTO _to FROM public.committee_members mb
      WHERE mb.active AND public.committee_email_deliverable(mb.email, mb.is_sample);
    IF _to IS NULL THEN CONTINUE; END IF;
    INSERT INTO public.committee_pack_emails(meeting_id, meets_on, recipients)
    VALUES (_m.id, (_m.meets_at AT TIME ZONE 'Asia/Riyadh')::date, cardinality(_to))
    ON CONFLICT DO NOTHING;
    IF NOT FOUND THEN CONTINUE; END IF;
    meeting_id := _m.id; title := _m.title; meets_at := _m.meets_at; location := _m.location; emails := _to;
    RETURN NEXT;
  END LOOP;
END $function$
;

CREATE OR REPLACE FUNCTION public.committee_present_voters(_meeting uuid)
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT count(*)::int FROM public.committee_attendance a JOIN public.committee_members m ON m.id = a.member_id
  WHERE a.meeting_id = _meeting AND a.status = 'present' AND m.active AND m.role IN ('chair','member')
$function$
;

CREATE OR REPLACE FUNCTION public.committee_public_decision(_item text)
 RETURNS TABLE(outcome text, decision text, from_ring text, to_ring text, decided_on date)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_not_suspended(auth.uid())
     OR NOT public.feature_allowed('governance_committee', auth.uid()) THEN RETURN; END IF;
  RETURN QUERY
    SELECT a.outcome, a.decision, a.from_ring, a.to_ring,
      (coalesce(a.decided_at, m.meets_at) AT TIME ZONE 'Asia/Riyadh')::date
    FROM public.committee_agenda_items a JOIN public.committee_meetings m ON m.id = a.meeting_id
    WHERE m.status = 'finalized' AND a.item_id = _item AND a.outcome IS NOT NULL
    ORDER BY coalesce(a.decided_at, m.meets_at) DESC LIMIT 1;
END $function$
;

CREATE OR REPLACE FUNCTION public.committee_quorum_required(_eligible integer)
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT CASE WHEN s.quorum_mode = 'fixed' AND s.quorum > 0 THEN s.quorum::int
              ELSE floor(greatest(coalesce(_eligible, 0), 0) / 2.0)::int + 1 END
  FROM (SELECT 1) x LEFT JOIN public.committee_settings s ON s.id = 1
$function$
;

CREATE OR REPLACE FUNCTION public.committee_quorum_state(_meeting uuid, _item uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _eligible int := public.committee_voting_count(_item); _present int; _required int;
BEGIN
  SELECT count(*)::int INTO _present FROM public.committee_attendance a JOIN public.committee_members m ON m.id = a.member_id
  WHERE a.meeting_id = _meeting AND a.status = 'present' AND m.active AND m.role IN ('chair','member')
    AND (_item IS NULL OR NOT public.committee_member_recused(_item, m.id));
  _required := public.committee_quorum_required(_eligible);
  RETURN jsonb_build_object('required', _required, 'eligible', _eligible, 'present', _present,
    'met', _eligible > 0 AND _present >= _required);
END $function$
;

CREATE OR REPLACE FUNCTION public.committee_recusal_can_manage(_member uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT coalesce(auth.uid() IS NOT NULL AND public.feature_allowed('governance_committee', auth.uid())
    AND public.is_not_suspended(auth.uid())
    AND (public.committee_access()
      OR coalesce(public.committee_my_member() = _member, false)
      OR EXISTS (SELECT 1 FROM public.committee_members s WHERE s.id = public.committee_my_member() AND s.role = 'secretary')), false)
$function$
;

CREATE OR REPLACE FUNCTION public.committee_recusal_declare(_item uuid, _member uuid, _reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _a public.committee_agenda_items; _r text := btrim(coalesce(_reason, ''));
BEGIN
  IF NOT public.committee_recusal_can_manage(_member) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  SELECT * INTO _a FROM public.committee_agenda_items WHERE id = _item FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
  IF _a.outcome IS NOT NULL THEN RAISE EXCEPTION 'already_decided'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.committee_members WHERE id = _member AND active) THEN RAISE EXCEPTION 'not_found'; END IF;
  IF length(_r) < 3 OR length(_r) > 500 THEN RAISE EXCEPTION 'recusal_reason_length'; END IF;
  -- The requester is already recused automatically; a declaration on top would hide that record.
  IF public.committee_member_is_requester(_item, _member) THEN RAISE EXCEPTION 'requester_recusal'; END IF;
  INSERT INTO public.committee_recusals(agenda_item_id, member_id, kind, reason, declared_by)
  VALUES (_item, _member, 'declared', _r, auth.uid())
  ON CONFLICT (agenda_item_id, member_id) DO UPDATE SET kind = 'declared', reason = EXCLUDED.reason,
    declared_by = EXCLUDED.declared_by, declared_at = now();
  -- A recused member's vote no longer counts; remove it so the tally and the record agree.
  DELETE FROM public.committee_votes WHERE agenda_item_id = _item AND member_id = _member;
  PERFORM public.committee_audit('committee.recusal_declared', _item::text, 'member ' || _member::text || ': ' || left(_r, 300));
END $function$
;

CREATE OR REPLACE FUNCTION public.committee_recusal_withdraw(_item uuid, _member uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _a public.committee_agenda_items;
BEGIN
  IF NOT public.committee_recusal_can_manage(_member) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  SELECT * INTO _a FROM public.committee_agenda_items WHERE id = _item FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
  IF _a.outcome IS NOT NULL THEN RAISE EXCEPTION 'already_decided'; END IF;
  IF public.committee_member_is_requester(_item, _member) THEN RAISE EXCEPTION 'requester_recusal'; END IF;
  DELETE FROM public.committee_recusals WHERE agenda_item_id = _item AND member_id = _member AND kind = 'declared';
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
  PERFORM public.committee_audit('committee.recusal_withdrawn', _item::text, 'member ' || _member::text);
END $function$
;

CREATE OR REPLACE FUNCTION public.committee_reminder_run(_now timestamp with time zone DEFAULT now())
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _cad text; _last timestamptz; _next timestamptz; _days numeric; _thr int; _sent int := 0;
  _ids uuid[]; _m record; _key text; _uids uuid[]; _today date := (_now AT TIME ZONE 'Asia/Riyadh')::date; _pd int;
BEGIN
  IF NOT public.feature_enabled('governance_committee') THEN RETURN jsonb_build_object('skipped','feature_disabled'); END IF;
  SELECT array_agg(DISTINCT x) INTO _ids FROM (
    SELECT unnest(public.active_admin_ids()) AS x
    UNION SELECT user_id FROM public.committee_managers WHERE public.is_not_suspended(user_id)) s;
  IF _ids IS NOT NULL THEN
    SELECT cadence INTO _cad FROM public.committee_settings WHERE id = 1;
    SELECT max(meets_at) INTO _last FROM public.committee_meetings WHERE status IN ('held','finalized');
    IF _last IS NOT NULL THEN
      _next := _last + CASE WHEN coalesce(_cad,'quarterly') = 'semiannual' THEN interval '6 months' ELSE interval '3 months' END;
      _days := extract(epoch FROM (_next - _now)) / 86400;
      _thr := CASE WHEN _days > 0 AND _days <= 3 THEN 3 WHEN _days > 0 AND _days <= 14 THEN 14 END;
      IF _thr IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.committee_meetings WHERE meets_at > _last AND status IN ('draft','review')) THEN
        _key := 'committee:suggested:' || to_char(_next AT TIME ZONE 'UTC', 'YYYY-MM-DD') || ':' || _thr;
        IF NOT EXISTS (SELECT 1 FROM public.notification_outbox WHERE event_key = _key) THEN
          PERFORM public.notify_users(_ids, _key, 'committee', NULL,
            'Governance committee: next meeting suggested for ' || to_char(_next AT TIME ZONE 'UTC', 'DD Mon YYYY')
            || ' (' || _thr || ' days) and none is scheduled yet.', '');
          _sent := _sent + 1;
        END IF;
      END IF;
    END IF;
    FOR _m IN SELECT id, title, meets_at FROM public.committee_meetings m
      WHERE status IN ('draft','review') AND meets_at > _now AND meets_at <= _now + interval '3 days'
        AND NOT EXISTS (SELECT 1 FROM public.committee_agenda_items a WHERE a.meeting_id = m.id) LOOP
      _key := 'committee:empty_agenda:' || _m.id || ':3';
      IF NOT EXISTS (SELECT 1 FROM public.notification_outbox WHERE event_key = _key) THEN
        PERFORM public.notify_users(_ids, _key, 'committee', NULL,
          'Governance committee: "' || left(_m.title, 120) || '" on ' || to_char(_m.meets_at AT TIME ZONE 'UTC', 'DD Mon YYYY')
          || ' has no agenda items yet.', '');
        _sent := _sent + 1;
      END IF;
    END LOOP;
  END IF;
  -- Linked members who have not voted yet, 1 day before a circulation closes (committee_notify applies the hold).
  FOR _m IN SELECT c.id, c.agenda_item_id, c.deadline, a.title FROM public.committee_circulations c
      JOIN public.committee_agenda_items a ON a.id = c.agenda_item_id
    WHERE c.status = 'open' AND c.deadline > _now AND c.deadline <= _now + interval '1 day' LOOP
    SELECT array_agg(mb.user_id) INTO _uids FROM public.committee_members mb
    WHERE mb.active AND mb.role IN ('chair','member') AND mb.user_id IS NOT NULL AND NOT mb.is_sample
      AND NOT public.committee_member_recused(_m.agenda_item_id, mb.id)
      AND NOT EXISTS (SELECT 1 FROM public.committee_votes v WHERE v.agenda_item_id = _m.agenda_item_id AND v.member_id = mb.id);
    IF _uids IS NOT NULL THEN
      _sent := _sent + public.committee_notify(_uids, 'committee:circulation:' || _m.id || ':due',
        'Committee vote by circulation closes soon: "' || left(_m.title, 120) || '" — vote by '
          || to_char(_m.deadline AT TIME ZONE 'Asia/Riyadh', 'DD Mon YYYY HH24:MI') || ' (Riyadh).',
        'يقترب موعد إغلاق تصويت اللجنة بالتمرير: «' || left(_m.title, 120) || '» — صوّت قبل '
          || to_char(_m.deadline AT TIME ZONE 'Asia/Riyadh', 'YYYY-MM-DD HH24:MI') || ' (توقيت الرياض).');
    END IF;
  END LOOP;
  -- Overdue follow-ups, once per action and due date, to the linked owner only.
  FOR _m IN SELECT ac.id, ac.description, ac.due_date, mb.user_id FROM public.committee_actions ac
      JOIN public.committee_members mb ON mb.id = ac.owner_member_id
    WHERE ac.status <> 'done' AND ac.due_date < _today AND mb.user_id IS NOT NULL AND mb.active AND NOT mb.is_sample LOOP
    _sent := _sent + public.committee_notify(ARRAY[_m.user_id], 'committee:action:' || _m.id || ':overdue:' || _m.due_date,
      'Committee follow-up overdue: "' || left(_m.description, 120) || '" was due ' || to_char(_m.due_date, 'DD Mon YYYY') || '.',
      'متابعة متأخرة للجنة: «' || left(_m.description, 120) || '» كان موعدها ' || to_char(_m.due_date, 'YYYY-MM-DD') || '.');
  END LOOP;
  -- Pre-read pack, once per meeting date, N days before a meeting in Review, to linked active members.
  SELECT pack_days INTO _pd FROM public.committee_settings WHERE id = 1;
  IF coalesce(_pd, 3) > 0 THEN
    FOR _m IN SELECT id, title, meets_at FROM public.committee_meetings
      WHERE status = 'review' AND meets_at > _now AND meets_at <= _now + make_interval(days => coalesce(_pd, 3)) LOOP
      SELECT array_agg(mb.user_id) INTO _uids FROM public.committee_members mb
        WHERE mb.active AND mb.user_id IS NOT NULL AND NOT mb.is_sample;
      IF _uids IS NOT NULL THEN
        _sent := _sent + public.committee_notify(_uids,
          'committee:pack:' || _m.id || ':' || to_char(_m.meets_at AT TIME ZONE 'Asia/Riyadh', 'YYYY-MM-DD'),
          'Pre-read pack ready: "' || left(_m.title, 120) || '" on '
            || to_char(_m.meets_at AT TIME ZONE 'Asia/Riyadh', 'DD Mon YYYY HH24:MI') || ' (Riyadh).',
          'حزمة القراءة المسبقة جاهزة: «' || left(_m.title, 120) || '» بتاريخ '
            || to_char(_m.meets_at AT TIME ZONE 'Asia/Riyadh', 'YYYY-MM-DD HH24:MI') || ' (توقيت الرياض).');
      END IF;
    END LOOP;
  END IF;
  RETURN jsonb_build_object('sent', _sent);
END $function$
;

CREATE OR REPLACE FUNCTION public.committee_require()
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  PERFORM public.feature_require('governance_committee', auth.uid());
  IF NOT public.committee_is_manager(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
END $function$
;

CREATE OR REPLACE FUNCTION public.committee_rules_get()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _s record; _n int;
BEGIN
  IF NOT public.committee_access() THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  SELECT cadence, quorum_mode, quorum, majority_rule, notices_released, pack_days, minutes_per_item, email_released
    INTO _s FROM public.committee_settings WHERE id = 1;
  _n := public.committee_voting_count(NULL);
  RETURN jsonb_build_object('cadence', coalesce(_s.cadence, 'quarterly'), 'quorumMode', coalesce(_s.quorum_mode, 'auto'),
    'quorum', coalesce(_s.quorum, 0), 'majorityRule', coalesce(_s.majority_rule, 'simple'),
    'voting', _n, 'required', public.committee_quorum_required(_n),
    'ready', _n > 0 AND _n >= public.committee_quorum_required(_n),
    'samples', (SELECT count(*) FROM public.committee_members WHERE is_sample),
    'noticesReleased', coalesce(_s.notices_released, false),
    'packDays', coalesce(_s.pack_days, 3), 'minutesPerItem', coalesce(_s.minutes_per_item, 10),
    'emailReleased', coalesce(_s.email_released, false));
END $function$
;

CREATE OR REPLACE FUNCTION public.committee_rules_save(_cadence text, _quorum_mode text, _quorum integer, _majority_rule text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  PERFORM public.committee_require();
  IF _cadence IS NULL OR _cadence NOT IN ('quarterly','semiannual') THEN RAISE EXCEPTION 'invalid_cadence'; END IF;
  IF _quorum_mode IS NULL OR _quorum_mode NOT IN ('auto','fixed') THEN RAISE EXCEPTION 'invalid_quorum'; END IF;
  IF _quorum_mode = 'fixed' AND (_quorum IS NULL OR _quorum < 1 OR _quorum > 50) THEN RAISE EXCEPTION 'invalid_quorum'; END IF;
  IF _majority_rule IS NULL OR _majority_rule NOT IN ('simple','two_thirds','unanimous') THEN RAISE EXCEPTION 'invalid_majority_rule'; END IF;
  INSERT INTO public.committee_settings(id, cadence, quorum_mode, quorum, majority_rule, updated_by)
  VALUES (1, _cadence, _quorum_mode, CASE WHEN _quorum_mode = 'fixed' THEN _quorum ELSE 0 END, _majority_rule, auth.uid())
  ON CONFLICT (id) DO UPDATE SET cadence = EXCLUDED.cadence, quorum_mode = EXCLUDED.quorum_mode,
    quorum = CASE WHEN EXCLUDED.quorum_mode = 'fixed' THEN EXCLUDED.quorum ELSE public.committee_settings.quorum END,
    majority_rule = EXCLUDED.majority_rule, updated_at = now(), updated_by = auth.uid();
  PERFORM public.committee_audit('committee.rules_saved', 'committee_settings',
    _cadence || ' quorum=' || CASE WHEN _quorum_mode = 'fixed' THEN _quorum::text ELSE 'auto' END || ' majority=' || _majority_rule);
END $function$
;

CREATE OR REPLACE FUNCTION public.committee_sample_members_remove()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _m record; _del int := 0; _off int := 0;
BEGIN
  PERFORM public.committee_require();
  IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  FOR _m IN SELECT id, active FROM public.committee_members WHERE is_sample ORDER BY id FOR UPDATE LOOP
    IF EXISTS (SELECT 1 FROM public.committee_votes v JOIN public.committee_agenda_items a ON a.id = v.agenda_item_id
                 JOIN public.committee_meetings mt ON mt.id = a.meeting_id
               WHERE v.member_id = _m.id AND (mt.status = 'finalized' OR a.outcome IS NOT NULL))
       OR EXISTS (SELECT 1 FROM public.committee_attendance at JOIN public.committee_meetings mt ON mt.id = at.meeting_id
                  WHERE at.member_id = _m.id AND mt.status = 'finalized')
       OR EXISTS (SELECT 1 FROM public.committee_recusals r JOIN public.committee_agenda_items a ON a.id = r.agenda_item_id
                    JOIN public.committee_meetings mt ON mt.id = a.meeting_id
                  WHERE r.member_id = _m.id AND (mt.status = 'finalized' OR a.outcome IS NOT NULL))
       OR EXISTS (SELECT 1 FROM public.committee_actions ac WHERE ac.owner_member_id = _m.id) THEN
      IF _m.active THEN
        UPDATE public.committee_members SET active = false, updated_at = now(), updated_by = auth.uid() WHERE id = _m.id;
        _off := _off + 1;
      END IF;
    ELSE
      DELETE FROM public.committee_votes WHERE member_id = _m.id;
      DELETE FROM public.committee_attendance WHERE member_id = _m.id;
      DELETE FROM public.committee_recusals WHERE member_id = _m.id;
      DELETE FROM public.committee_members WHERE id = _m.id;
      _del := _del + 1;
    END IF;
  END LOOP;
  PERFORM public.committee_audit('committee.sample_members_removed', 'committee_members',
    format('deleted=%s deactivated=%s', _del, _off));
  RETURN jsonb_build_object('deleted', _del, 'deactivated', _off);
END $function$
;

CREATE OR REPLACE FUNCTION public.committee_settings_save(_cadence text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  PERFORM public.committee_require();
  IF _cadence NOT IN ('quarterly','semiannual') THEN RAISE EXCEPTION 'invalid_cadence'; END IF;
  INSERT INTO public.committee_settings(id, cadence, updated_by) VALUES (1, _cadence, auth.uid())
  ON CONFLICT (id) DO UPDATE SET cadence = EXCLUDED.cadence, updated_at = now(), updated_by = auth.uid();
  PERFORM public.committee_audit('committee.settings_saved', 'cadence', _cadence);
END $function$
;

CREATE OR REPLACE FUNCTION public.committee_settings_update(_cadence text, _quorum integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF _quorum IS NULL OR _quorum < 0 OR _quorum > 50 THEN PERFORM public.committee_require(); RAISE EXCEPTION 'invalid_quorum'; END IF;
  PERFORM public.committee_rules_save(_cadence, CASE WHEN _quorum = 0 THEN 'auto' ELSE 'fixed' END, _quorum,
    coalesce((SELECT majority_rule FROM public.committee_settings WHERE id = 1), 'simple'));
END $function$
;

CREATE OR REPLACE FUNCTION public.committee_valid_quadrant(_q text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT _q IS NOT NULL AND EXISTS (SELECT 1 FROM public.radar_config c, jsonb_array_elements(coalesce(c.value, '[]'::jsonb)) e
    WHERE c.key = 'categories' AND e->>'id' = _q)
$function$
;

CREATE OR REPLACE FUNCTION public.committee_vote_cast_self(_item uuid, _vote text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _a public.committee_agenda_items; _status text; _me uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT public.feature_allowed('governance_committee', auth.uid()) OR NOT public.is_not_suspended(auth.uid()) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  _me := public.committee_my_member();
  IF _me IS NULL THEN RAISE EXCEPTION 'not_linked_member'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.committee_members WHERE id = _me AND role IN ('chair','member')) THEN
    RAISE EXCEPTION 'not_a_voting_member';
  END IF;
  SELECT * INTO _a FROM public.committee_agenda_items WHERE id = _item FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
  IF _a.outcome IS NOT NULL THEN RAISE EXCEPTION 'already_decided'; END IF;
  SELECT status INTO _status FROM public.committee_meetings WHERE id = _a.meeting_id;
  IF _status = 'held' THEN
    IF NOT EXISTS (SELECT 1 FROM public.committee_attendance WHERE meeting_id = _a.meeting_id AND member_id = _me AND status = 'present') THEN
      RAISE EXCEPTION 'member_not_present';
    END IF;
  ELSIF NOT EXISTS (SELECT 1 FROM public.committee_circulations WHERE agenda_item_id = _item AND status = 'open' AND deadline > now()) THEN
    RAISE EXCEPTION 'voting_closed';
  END IF;
  IF public.committee_member_recused(_item, _me) THEN RAISE EXCEPTION 'member_recused'; END IF;
  IF _vote IS NULL THEN
    DELETE FROM public.committee_votes WHERE agenda_item_id = _item AND member_id = _me;
  ELSE
    IF _vote NOT IN ('for','against','abstain') THEN RAISE EXCEPTION 'invalid_vote'; END IF;
    INSERT INTO public.committee_votes(agenda_item_id, member_id, vote, recorded_by, cast_by) VALUES (_item, _me, _vote, auth.uid(), 'self')
    ON CONFLICT (agenda_item_id, member_id) DO UPDATE SET vote = EXCLUDED.vote, recorded_by = auth.uid(), recorded_at = now(), cast_by = 'self';
  END IF;
  PERFORM public.committee_audit('committee.vote_self', _item::text, CASE WHEN _vote IS NULL THEN 'cleared' ELSE 'cast' END);
END $function$
;

CREATE OR REPLACE FUNCTION public.committee_vote_result(_item uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _rule text; _for int; _against int; _abstain int; _cf int; _ca int; _cast text; _res text; _tie boolean := false;
BEGIN
  SELECT coalesce((SELECT majority_rule FROM public.committee_settings WHERE id = 1), 'simple') INTO _rule;
  SELECT count(*) FILTER (WHERE v.vote = 'for'), count(*) FILTER (WHERE v.vote = 'against'),
         count(*) FILTER (WHERE v.vote = 'abstain'),
         count(*) FILTER (WHERE v.vote = 'for' AND m.role = 'chair'), count(*) FILTER (WHERE v.vote = 'against' AND m.role = 'chair')
    INTO _for, _against, _abstain, _cf, _ca
  FROM public.committee_votes v JOIN public.committee_members m ON m.id = v.member_id
  WHERE v.agenda_item_id = _item AND NOT public.committee_member_recused(_item, v.member_id);
  IF _for + _against = 0 THEN _res := 'no_votes';
  ELSIF _rule = 'unanimous' THEN _res := CASE WHEN _against = 0 THEN 'passed' ELSE 'not_passed' END;
  ELSIF _rule = 'two_thirds' THEN _res := CASE WHEN _for * 3 >= (_for + _against) * 2 THEN 'passed' ELSE 'not_passed' END;
  ELSIF _for > _against THEN _res := 'passed';
  ELSIF _for < _against THEN _res := 'not_passed';
  ELSE
    _tie := true;
    _cast := CASE WHEN _cf > 0 AND _ca = 0 THEN 'for' WHEN _ca > 0 AND _cf = 0 THEN 'against' END;
    _res := CASE WHEN _cast = 'for' THEN 'passed' ELSE 'not_passed' END;
  END IF;
  RETURN jsonb_build_object('for', _for, 'against', _against, 'abstain', _abstain, 'rule', _rule,
    'result', _res, 'tie', _tie, 'chairCasting', _cast);
END $function$
;

CREATE OR REPLACE FUNCTION public.committee_vote_set(_item uuid, _member uuid, _vote text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _a public.committee_agenda_items; _status text;
BEGIN
  PERFORM public.committee_require();
  SELECT * INTO _a FROM public.committee_agenda_items WHERE id = _item FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
  SELECT status INTO _status FROM public.committee_meetings WHERE id = _a.meeting_id;
  IF _status <> 'held' THEN RAISE EXCEPTION 'meeting_not_in_session'; END IF;
  IF _a.outcome IS NOT NULL THEN RAISE EXCEPTION 'already_decided'; END IF;
  IF EXISTS (SELECT 1 FROM public.committee_votes WHERE agenda_item_id = _item AND member_id = _member AND cast_by = 'self') THEN
    RAISE EXCEPTION 'self_vote_locked';
  END IF;
  IF _vote IS NULL THEN
    DELETE FROM public.committee_votes WHERE agenda_item_id = _item AND member_id = _member;
    RETURN;
  END IF;
  IF _vote NOT IN ('for','against','abstain') THEN RAISE EXCEPTION 'invalid_vote'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.committee_members WHERE id = _member AND active AND role IN ('chair','member')) THEN
    RAISE EXCEPTION 'not_a_voting_member';
  END IF;
  IF public.committee_member_recused(_item, _member) THEN RAISE EXCEPTION 'member_recused'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.committee_attendance WHERE meeting_id = _a.meeting_id AND member_id = _member AND status = 'present') THEN
    RAISE EXCEPTION 'member_not_present';
  END IF;
  INSERT INTO public.committee_votes(agenda_item_id, member_id, vote, recorded_by, cast_by) VALUES (_item, _member, _vote, auth.uid(), 'proxy')
  ON CONFLICT (agenda_item_id, member_id) DO UPDATE SET vote = EXCLUDED.vote, recorded_by = auth.uid(), recorded_at = now(), cast_by = 'proxy';
END $function$
;

CREATE OR REPLACE FUNCTION public.committee_voting_count(_item uuid DEFAULT NULL::uuid)
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT count(*)::int FROM public.committee_members m
  WHERE m.active AND m.role IN ('chair','member')
    AND (_item IS NULL OR NOT public.committee_member_recused(_item, m.id))
$function$
;

CREATE OR REPLACE FUNCTION public.credential_request_decide(_id uuid, _actor uuid, _approve boolean)
 RETURNS admin_credential_requests
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE r public.admin_credential_requests;
BEGIN
  SELECT * INTO r FROM public.admin_credential_requests WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
  IF r.status <> 'pending' THEN RAISE EXCEPTION 'not_pending'; END IF;
  IF r.expires_at <= now() THEN
    UPDATE public.admin_credential_requests SET status = 'expired' WHERE id = _id;
    RAISE EXCEPTION 'expired';
  END IF;
  IF _actor = r.requested_by OR _actor = r.target_user THEN RAISE EXCEPTION 'self'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.user_roles ur JOIN auth.users u ON u.id = ur.user_id
     WHERE ur.user_id = _actor AND ur.role = 'admin' AND (u.banned_until IS NULL OR u.banned_until <= now()))
  THEN RAISE EXCEPTION 'forbidden'; END IF;
  UPDATE public.admin_credential_requests
    SET status = CASE WHEN _approve THEN 'approved' ELSE 'rejected' END, decided_by = _actor, decided_at = now()
    WHERE id = _id RETURNING * INTO r;
  RETURN r;
END $function$
;

CREATE OR REPLACE FUNCTION public.demo_snapshot_build()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  PERFORM public.feature_require_operation('demo_data');
  IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
  RETURN jsonb_build_object(
    'format', 'e20e-radar-demo', 'version', 1, 'generated_at', now(),
    'items', coalesce((SELECT jsonb_agg(jsonb_build_object('id', id, 'sort', sort, 'data', data) ORDER BY sort, id) FROM radar_items), '[]'::jsonb),
    'categories', coalesce((SELECT value FROM radar_config WHERE key='categories'), '[]'::jsonb),
    'settings', coalesce((SELECT value - 'requireAdminMfa' FROM radar_config WHERE key='settings'), '{}'::jsonb),
    'stewardship', coalesce((SELECT jsonb_agg(to_jsonb(s) - 'owner_user_id' - 'updated_by' - 'revision' - 'updated_at' ORDER BY item_id) FROM technology_stewardship s), '[]'::jsonb)
  );
END $function$
;

CREATE OR REPLACE FUNCTION public.demo_snapshot_capture(_note text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE d jsonb; nid uuid;
BEGIN
  PERFORM public.feature_require_operation('demo_data');
  IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
  d := public.demo_snapshot_build();
  INSERT INTO demo_snapshots(created_by, note, item_count, data)
  VALUES (auth.uid(), left(coalesce(_note,''), 200), jsonb_array_length(d->'items'), d)
  RETURNING id INTO nid;
  RETURN nid;
END $function$
;

CREATE OR REPLACE FUNCTION public.dependency_monitor_summary()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT public.feature_allowed('dependency_monitoring', auth.uid())
     OR NOT public.security_is_viewer(auth.uid()) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object(
    'latest', (SELECT to_jsonb(r) - 'id' FROM public.dependency_scan_reports r ORDER BY received_at DESC LIMIT 1),
    'advisories', coalesce((SELECT jsonb_agg(to_jsonb(a) - 'fingerprint' - 'last_report_id' ORDER BY a.last_seen_at DESC)
       FROM (SELECT * FROM public.dependency_advisories ORDER BY last_seen_at DESC LIMIT 200) a), '[]'::jsonb),
    'notices_enabled', (SELECT notices_enabled FROM public.dependency_monitor_settings WHERE id));
END $function$
;

CREATE OR REPLACE FUNCTION public.dependency_scan_ingest(_report jsonb, _nonce text, _sent_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  _id bigint; _f jsonb; _fp text; _new boolean; _sev text; _notify boolean; _new_count int := 0;
  _notified int := 0; _n int;
BEGIN
  IF _sent_at IS NULL OR _sent_at < now() - interval '10 minutes' OR _sent_at > now() + interval '2 minutes' THEN
    RAISE EXCEPTION 'stale_request' USING ERRCODE = '22023';
  END IF;
  IF jsonb_typeof(_report) <> 'object' OR pg_column_size(_report) > 262144 THEN
    RAISE EXCEPTION 'invalid_report' USING ERRCODE = '22023';
  END IF;
  _n := jsonb_array_length(coalesce(_report->'findings','[]'::jsonb));
  IF _n > 500 THEN RAISE EXCEPTION 'too_many_findings' USING ERRCODE = '22023'; END IF;
  DELETE FROM public.dependency_ingest_nonces WHERE received_at < now() - interval '1 day';
  BEGIN
    INSERT INTO public.dependency_ingest_nonces(nonce) VALUES (_nonce);
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'replay' USING ERRCODE = '22023';
  END;
  BEGIN
    INSERT INTO public.dependency_scan_reports(repository, workflow, run_id, run_attempt, head_sha, event,
      scan_status, incomplete_reasons, counts)
    VALUES (_report->>'repository', _report->>'workflow', (_report->>'run_id')::bigint,
      (_report->>'run_attempt')::int, _report->>'sha', _report->>'event', _report->>'scan_status',
      ARRAY(SELECT left(x, 120) FROM jsonb_array_elements_text(coalesce(_report->'incomplete_reasons','[]')) x),
      jsonb_build_object('findings', _n))
    RETURNING id INTO _id;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'replay' USING ERRCODE = '22023';
  END;
  SELECT s.notices_enabled AND public.feature_enabled('dependency_monitoring') INTO _notify
  FROM public.dependency_monitor_settings s WHERE s.id;
  FOR _f IN SELECT * FROM jsonb_array_elements(coalesce(_report->'findings','[]'::jsonb)) LOOP
    _sev := _f->>'severity';
    _fp := encode(sha256(convert_to(concat_ws('|', _f->>'package', _f->>'version', _f->>'advisory_id'), 'UTF8')), 'hex');
    INSERT INTO public.dependency_advisories(fingerprint, package, version, advisory_id, severity, exposure,
      patched_version, last_report_id)
    VALUES (_fp, _f->>'package', _f->>'version', _f->>'advisory_id', _sev, _f->>'exposure',
      nullif(_f->>'patched', ''), _id)
    ON CONFLICT (fingerprint) DO UPDATE SET last_seen_at = now(), last_report_id = _id,
      severity = EXCLUDED.severity, exposure = EXCLUDED.exposure, patched_version = EXCLUDED.patched_version
    RETURNING (xmax = 0) INTO _new;
    IF _new THEN _new_count := _new_count + 1; END IF;
    IF coalesce(_notify, false) AND _sev IN ('high','critical') THEN
      UPDATE public.dependency_advisories SET notified_at = now()
       WHERE fingerprint = _fp AND notified_at IS NULL;
      IF FOUND THEN
        PERFORM public.notify_users(ARRAY(SELECT DISTINCT r.user_id FROM public.user_roles r
          WHERE r.role = 'admin' AND public.is_active_admin(r.user_id)), 'dep:' || _fp, 'ops_alert', NULL,
          left(format('Dependency advisory %s in %s@%s (%s, %s exposure)', _f->>'advisory_id',
            _f->>'package', _f->>'version', _sev, _f->>'exposure'), 300), '');
        _notified := _notified + 1;
      END IF;
    END IF;
  END LOOP;
  RETURN jsonb_build_object('report_id', _id, 'new_advisories', _new_count, 'notified', _notified);
END $function$
;

CREATE OR REPLACE FUNCTION public.editor_quadrants_set(_user uuid, _quadrants text[])
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE n integer;
BEGIN
  IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF _user IS NULL THEN RAISE EXCEPTION 'invalid_user'; END IF;
  IF EXISTS (SELECT 1 FROM unnest(COALESCE(_quadrants,'{}')) q
             WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(COALESCE((SELECT value FROM public.radar_config WHERE key='categories'),'[]')) c WHERE c->>'id' = q)) THEN
    RAISE EXCEPTION 'invalid_quadrant';
  END IF;
  DELETE FROM public.editor_quadrants WHERE user_id = _user;
  INSERT INTO public.editor_quadrants(user_id, quadrant, granted_by)
    SELECT DISTINCT _user, q, auth.uid() FROM unnest(COALESCE(_quadrants,'{}')) q;
  GET DIAGNOSTICS n = ROW_COUNT;
  INSERT INTO public.admin_activity(user_id, action, target, details)
    VALUES (auth.uid(), 'editor_quadrants_set', _user::text, CASE WHEN n = 0 THEN 'all quadrants' ELSE array_to_string(_quadrants, ', ') END);
  RETURN n;
END $function$
;

CREATE OR REPLACE FUNCTION public.evaluation_reminder_config()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
 PERFORM public.evaluation_reminder_require_admin();
 RETURN jsonb_build_object('staleDays',(SELECT stale_days FROM public.evaluation_reminder_settings WHERE id),
 'deliveryReleased',(SELECT delivery_released FROM public.evaluation_reminder_settings WHERE id),
 'lastRun',(SELECT jsonb_build_object('at',ran_at,'result',result) FROM public.evaluation_reminder_runs ORDER BY ran_at DESC LIMIT 1));
END $function$
;

CREATE OR REPLACE FUNCTION public.evaluation_reminder_email_claim()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE month_key text:=to_char(now() AT TIME ZONE 'Asia/Riyadh','YYYY-MM'); result jsonb;
BEGIN
 IF NOT public.feature_enabled('evaluation_reminder') OR NOT coalesce((SELECT delivery_released FROM public.evaluation_reminder_settings WHERE id),false) THEN RETURN '[]'::jsonb; END IF;
 WITH candidates AS (
 SELECT n.user_id,u.email,n.evaluation_items FROM public.notifications n
 JOIN auth.users u ON u.id=n.user_id AND (u.banned_until IS NULL OR u.banned_until<=now())
 JOIN public.notification_preferences p ON p.user_id=n.user_id AND p.email_requested AND NOT p.unsubscribed_all
 WHERE n.dedupe_key='evaluation:'||month_key||':'||n.user_id::text AND u.email IS NOT NULL
 ), claimed AS (
 INSERT INTO public.evaluation_reminder_email_sends(user_id,month)
 SELECT user_id,month_key FROM candidates ON CONFLICT DO NOTHING RETURNING user_id
 ) SELECT coalesce(jsonb_agg(jsonb_build_object('userId',c.user_id,'email',c.email,'items',c.evaluation_items)),'[]'::jsonb) INTO result
 FROM candidates c JOIN claimed x ON x.user_id=c.user_id;
 RETURN result;
END $function$
;

CREATE OR REPLACE FUNCTION public.evaluation_reminder_plan(_today date, _days integer)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
 WITH stale AS (
 SELECT i.id, coalesce(p.data->>'name',i.id) AS name,i.data->>'quadrant' AS quadrant,
 coalesce(s.owner_user_id,a.owner_id) AS owner,
 CASE WHEN nullif(i.data->>'nextReviewDate','')::date<_today THEN 'overdue' ELSE 'inactive' END AS reason
 FROM public.radar_items i JOIN public.radar_items_public p ON p.id=i.id
 LEFT JOIN public.technology_stewardship s ON s.item_id=i.id
 LEFT JOIN public.technology_access_state a ON a.item_id=i.id
 WHERE nullif(i.data->>'nextReviewDate','')::date<_today OR
 (SELECT max(d) FROM (
 SELECT s.last_reviewed AS d UNION ALL SELECT a.created_on UNION ALL
 SELECT max(e.created_at AT TIME ZONE 'Asia/Riyadh')::date FROM public.radar_change_events e WHERE e.item_id=i.id UNION ALL
 SELECT max(public.history_date(h->>'date')) FROM jsonb_array_elements(coalesce(i.data->'history','[]')) h
 ) dates) <= _today-_days
 ), assigned AS (
 SELECT s.*,u.id AS recipient FROM stale s JOIN auth.users u ON (u.banned_until IS NULL OR u.banned_until<=now())
 AND (
 (s.owner IS NOT NULL AND u.id=s.owner) OR
 (s.owner IS NULL AND EXISTS(SELECT 1 FROM public.user_roles r WHERE r.user_id=u.id AND r.role='editor') AND public.perm_can_quadrant(u.id,s.quadrant,true)) OR
 (s.owner IS NULL AND public.is_active_admin(u.id) AND NOT EXISTS(
 SELECT 1 FROM public.user_roles r JOIN auth.users e ON e.id=r.user_id WHERE r.role='editor' AND (e.banned_until IS NULL OR e.banned_until<=now()) AND public.perm_can_quadrant(e.id,s.quadrant,true)))
 ) LEFT JOIN public.notification_preferences pref ON pref.user_id=u.id
 WHERE NOT coalesce(pref.unsubscribed_all,false)
 AND public.feature_allowed('reviews',u.id) AND public.feature_allowed('follows',u.id)
 ), grouped AS (
 SELECT recipient,jsonb_agg(jsonb_build_object('id',id,'name',name,'reason',reason) ORDER BY id) AS items FROM assigned GROUP BY recipient
 ) SELECT coalesce(jsonb_agg(jsonb_build_object('userId',g.recipient,'label',coalesce(nullif(u.raw_user_meta_data->>'full_name',''),u.email,g.recipient::text),'items',g.items) ORDER BY g.recipient),'[]'::jsonb)
 FROM grouped g JOIN auth.users u ON u.id=g.recipient
$function$
;

CREATE OR REPLACE FUNCTION public.evaluation_reminder_preview(_days integer DEFAULT 180)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
 PERFORM public.evaluation_reminder_require_admin();
 IF _days IS NULL OR _days NOT BETWEEN 30 AND 730 THEN RAISE EXCEPTION 'invalid_stale_days'; END IF;
 RETURN public.evaluation_reminder_plan((now() AT TIME ZONE 'Asia/Riyadh')::date,_days);
END $function$
;

CREATE OR REPLACE FUNCTION public.evaluation_reminder_require_admin()
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
 IF auth.uid() IS NULL OR NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
 IF coalesce((SELECT (value->>'requireAdminMfa')::boolean FROM public.radar_config WHERE key='settings'),false) AND coalesce(auth.jwt()->>'aal','')<>'aal2' THEN RAISE EXCEPTION 'mfa_required' USING ERRCODE='42501'; END IF;
END $function$
;

CREATE OR REPLACE FUNCTION public.evaluation_reminder_run()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE today date:=(now() AT TIME ZONE 'Asia/Riyadh')::date; first_day date; month_key text:=to_char(today,'YYYY-MM'); cfg public.evaluation_reminder_settings;
 plan jsonb; recipient jsonb; key text; sent integer:=0; result jsonb;
BEGIN
 IF NOT public.feature_enabled('evaluation_reminder') THEN RETURN jsonb_build_object('skipped','feature_disabled'); END IF;
 SELECT * INTO cfg FROM public.evaluation_reminder_settings WHERE id;
 IF NOT cfg.delivery_released THEN RETURN jsonb_build_object('skipped','live_delivery_hold'); END IF;
 first_day:=date_trunc('month',today)::date;
 WHILE NOT public.is_working_day(first_day) LOOP first_day:=first_day+1; END LOOP;
 IF today<>first_day THEN RETURN jsonb_build_object('skipped','not_first_working_day'); END IF;
 PERFORM pg_advisory_xact_lock(hashtext('evaluation:'||month_key));
 IF EXISTS(SELECT 1 FROM public.evaluation_reminder_runs WHERE month=month_key) THEN RETURN jsonb_build_object('skipped','already_run'); END IF;
 plan:=public.evaluation_reminder_plan(today,cfg.stale_days);
 FOR recipient IN SELECT value FROM jsonb_array_elements(plan) LOOP
 key:='evaluation:'||month_key||':'||(recipient->>'userId');
 IF EXISTS(SELECT 1 FROM public.notification_outbox WHERE event_key=key) THEN CONTINUE; END IF;
 PERFORM public.notify_users(ARRAY[(recipient->>'userId')::uuid],key,'request_stage',NULL,
 'Monthly evaluation: '||jsonb_array_length(recipient->'items')||' technologies need review.','');
 UPDATE public.notification_outbox SET payload=payload||jsonb_build_object('evaluation_items',recipient->'items') WHERE event_key=key;
 UPDATE public.notifications SET evaluation_items=recipient->'items' WHERE dedupe_key=key AND user_id=(recipient->>'userId')::uuid;
 sent:=sent+1;
 END LOOP;
 result:=jsonb_build_object('recipients',sent,'month',month_key,'email','held');
 INSERT INTO public.evaluation_reminder_runs(month,result) VALUES(month_key,result);
 RETURN result;
END $function$
;

CREATE OR REPLACE FUNCTION public.evaluation_reminder_save(_days integer, _reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
 PERFORM public.evaluation_reminder_require_admin();
 IF _days IS NULL OR _days NOT BETWEEN 30 AND 730 THEN RAISE EXCEPTION 'invalid_stale_days'; END IF;
 IF _reason IS NULL OR length(btrim(_reason))<5 OR length(_reason)>1000 THEN RAISE EXCEPTION 'reason_required'; END IF;
 UPDATE public.evaluation_reminder_settings SET stale_days=_days,updated_at=now() WHERE id;
 PERFORM public.audit_record(auth.uid(),'evaluation.settings','evaluation_reminder','success',btrim(_reason));
END $function$
;

CREATE OR REPLACE FUNCTION public.feature_actor_names(_ids uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$ BEGIN IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF; RETURN coalesce((SELECT jsonb_object_agg(u.id::text,coalesce(nullif(u.raw_user_meta_data->>'full_name',''),nullif(u.raw_user_meta_data->>'name',''),split_part(u.email,'@',1))) FROM auth.users u WHERE u.id=ANY(_ids)), '{}'); END $function$
;

CREATE OR REPLACE FUNCTION public.feature_allowed(_key text, _uid uuid DEFAULT auth.uid(), _seen text[] DEFAULT '{}'::text[])
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE r public.feature_registry; f public.feature_flags; role_name text; parent text; any_ok boolean:=false;
BEGIN
 SELECT * INTO r FROM public.feature_registry WHERE key=_key; IF NOT FOUND OR _key=ANY(_seen) THEN RETURN false; END IF;
 IF r.core THEN RETURN true; END IF;
 SELECT * INTO f FROM public.feature_flags WHERE key=_key;
 IF NOT coalesce(f.enabled,r.default_on) THEN RETURN false; END IF;
 -- R11: audience answers for another account would reveal that account's role.
 IF _uid IS NOT NULL AND coalesce(f.audience,'everyone') <> 'everyone' AND NOT public.r11_may_inspect(_uid) THEN RETURN false; END IF;
 SELECT role::text INTO role_name FROM public.user_roles WHERE user_id=_uid;
 IF coalesce(f.audience,'everyone')='signed_in' AND role_name IS NULL THEN RETURN false; END IF;
 IF f.audience='staff' AND coalesce(role_name,'') NOT IN ('editor','admin') THEN RETURN false; END IF;
 IF f.audience='admins' AND (role_name IS DISTINCT FROM 'admin' OR NOT public.is_active_admin(_uid)) THEN RETURN false; END IF;
 FOREACH parent IN ARRAY r.depends_on LOOP IF NOT public.feature_allowed(parent,_uid,_seen||_key) THEN RETURN false; END IF; END LOOP;
 IF cardinality(r.depends_on_any)>0 THEN FOREACH parent IN ARRAY r.depends_on_any LOOP any_ok:=any_ok OR public.feature_allowed(parent,_uid,_seen||_key); END LOOP; IF NOT any_ok THEN RETURN false; END IF; END IF;
 RETURN true;
END $function$
;

CREATE OR REPLACE FUNCTION public.feature_enabled(_key text, _seen text[] DEFAULT '{}'::text[])
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$ DECLARE r public.feature_registry; on_state boolean; parent text; any_on boolean:=false; BEGIN SELECT * INTO r FROM public.feature_registry WHERE key=_key; IF NOT FOUND OR _key=ANY(_seen) THEN RETURN false; END IF; IF r.core THEN RETURN true; END IF; SELECT enabled INTO on_state FROM public.feature_flags WHERE key=_key; IF NOT coalesce(on_state,r.default_on) THEN RETURN false; END IF; FOREACH parent IN ARRAY r.depends_on LOOP IF NOT public.feature_enabled(parent,_seen||_key) THEN RETURN false; END IF; END LOOP; IF cardinality(r.depends_on_any)>0 THEN FOREACH parent IN ARRAY r.depends_on_any LOOP any_on:=any_on OR public.feature_enabled(parent,_seen||_key); END LOOP; IF NOT any_on THEN RETURN false; END IF; END IF; RETURN true; END $function$
;

CREATE OR REPLACE FUNCTION public.feature_event_immutable()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$ BEGIN RAISE EXCEPTION 'immutable_feature_history'; END $function$
;

CREATE OR REPLACE FUNCTION public.feature_flag_set(_changes jsonb, _reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE c jsonb; r public.feature_registry; prev public.feature_flags; old_on boolean; old_audience text; summary text; n integer:=0;
BEGIN
 IF auth.uid() IS NULL OR NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
 IF coalesce((SELECT (value->>'requireAdminMfa')::boolean FROM public.radar_config WHERE key='settings'),false) AND coalesce(auth.jwt()->>'aal','')<>'aal2' THEN RAISE EXCEPTION 'mfa_required' USING ERRCODE='42501'; END IF;
 IF _reason IS NULL OR length(btrim(_reason))<5 OR length(_reason)>1000 THEN RAISE EXCEPTION 'reason_required'; END IF;
 IF jsonb_typeof(_changes) IS DISTINCT FROM 'array' OR jsonb_array_length(_changes)<1 OR jsonb_array_length(_changes)>100 THEN RAISE EXCEPTION 'invalid_changes'; END IF;
 IF (SELECT count(*)<>count(DISTINCT x->>'key') FROM jsonb_array_elements(_changes) x) THEN RAISE EXCEPTION 'duplicate_keys'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('feature_flags'));
 FOR c IN SELECT * FROM jsonb_array_elements(_changes) LOOP
  SELECT * INTO r FROM public.feature_registry WHERE key=c->>'key';
  IF NOT FOUND THEN RAISE EXCEPTION 'unknown_feature'; END IF; IF r.core THEN RAISE EXCEPTION 'core_feature'; END IF;
  IF jsonb_typeof(c->'enabled') IS DISTINCT FROM 'boolean' OR coalesce(c->>'audience','') NOT IN ('everyone','signed_in','staff','admins') THEN RAISE EXCEPTION 'invalid_feature_state'; END IF;
  SELECT * INTO prev FROM public.feature_flags WHERE key=r.key FOR UPDATE;
  old_on:=coalesce(prev.enabled,r.default_on); old_audience:=coalesce(prev.audience,'everyone');
  IF old_on=(c->>'enabled')::boolean AND old_audience=c->>'audience' THEN CONTINUE; END IF;
  INSERT INTO public.feature_flags(key,enabled,audience,updated_by,reason) VALUES(r.key,(c->>'enabled')::boolean,c->>'audience',auth.uid(),btrim(_reason)) ON CONFLICT(key) DO UPDATE SET enabled=excluded.enabled,audience=excluded.audience,updated_by=excluded.updated_by,updated_at=now(),reason=excluded.reason;
  INSERT INTO public.feature_flag_events(key,old_enabled,new_enabled,old_audience,new_audience,reason,actor) VALUES(r.key,old_on,(c->>'enabled')::boolean,old_audience,c->>'audience',btrim(_reason),auth.uid());
  summary:=r.key||': '||CASE WHEN old_on THEN 'on' ELSE 'off' END||'→'||CASE WHEN (c->>'enabled')::boolean THEN 'on' ELSE 'off' END||' (audience '||old_audience||'→'||(c->>'audience')||'); '||btrim(_reason);
  PERFORM public.audit_record(auth.uid(),'feature.toggle',r.key,'success',summary); n:=n+1;
 END LOOP;
 RETURN jsonb_build_object('ok',true,'changed',n);
END $function$
;

CREATE OR REPLACE FUNCTION public.feature_flags_admin()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$ BEGIN
 IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
 RETURN coalesce((SELECT jsonb_agg(to_jsonb(f)) FROM public.feature_flags f),'[]');
END $function$
;

CREATE OR REPLACE FUNCTION public.feature_require(_key text, _uid uuid DEFAULT auth.uid())
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$ BEGIN
 IF NOT public.feature_allowed(_key,_uid) THEN RAISE EXCEPTION 'feature_disabled' USING ERRCODE='42501'; END IF;
END $function$
;

CREATE OR REPLACE FUNCTION public.feature_require_operation(_key text)
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$ BEGIN IF auth.role()='service_role' THEN IF NOT public.feature_enabled(_key) THEN RAISE EXCEPTION 'feature_disabled' USING ERRCODE='42501'; END IF; ELSE PERFORM public.feature_require(_key,auth.uid()); END IF; END $function$
;

CREATE OR REPLACE FUNCTION public.feature_table_write_gate()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$ BEGIN PERFORM public.feature_require_operation(TG_ARGV[0]); IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW; END $function$
;

CREATE OR REPLACE FUNCTION public.governance_next_stage(_stage text, _financial boolean)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
 SELECT CASE _stage WHEN 'triage' THEN 'architecture' WHEN 'architecture' THEN 'security'
  WHEN 'security' THEN CASE WHEN _financial THEN 'financial' ELSE 'committee' END
  WHEN 'financial' THEN 'committee' ELSE NULL END
$function$
;

CREATE OR REPLACE FUNCTION public.governance_policy_save(_quorum integer, _allow_self_approval boolean, _allow_reopen boolean, _financial_default boolean, _sla_days jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE k text;
BEGIN
 IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Admins only'; END IF;
 IF _quorum IS NULL OR _quorum NOT BETWEEN 1 AND 9 THEN RAISE EXCEPTION 'Quorum must be between 1 and 9'; END IF;
 IF jsonb_typeof(_sla_days) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Invalid SLA'; END IF;
 FOREACH k IN ARRAY ARRAY['triage','architecture','security','financial','committee'] LOOP
  IF jsonb_typeof(_sla_days->k) IS DISTINCT FROM 'number' OR (_sla_days->>k)::numeric NOT BETWEEN 1 AND 90 OR (_sla_days->>k)::numeric <> floor((_sla_days->>k)::numeric) THEN RAISE EXCEPTION 'SLA days must be whole numbers from 1 to 90'; END IF;
 END LOOP;
 UPDATE public.governance_policy SET quorum=_quorum, allow_self_approval=coalesce(_allow_self_approval,false), allow_reopen=coalesce(_allow_reopen,true), financial_default=coalesce(_financial_default,false),
  sla_days=jsonb_build_object('triage',(_sla_days->>'triage')::int,'architecture',(_sla_days->>'architecture')::int,'security',(_sla_days->>'security')::int,'financial',(_sla_days->>'financial')::int,'committee',(_sla_days->>'committee')::int),
  updated_at=now(), updated_by=auth.uid() WHERE id;
 INSERT INTO public.admin_activity(user_id,action,target,details) VALUES(auth.uid(),'governance_policy_save','governance_policy',_quorum::text);
 RETURN (SELECT to_jsonb(g) FROM public.governance_policy g WHERE id);
END $function$
;

CREATE OR REPLACE FUNCTION public.governance_reviewers()
 RETURNS TABLE(user_id uuid, email text, role text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
 IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Admins only'; END IF;
 RETURN QUERY SELECT r.user_id, u.email::text, r.role::text FROM public.user_roles r JOIN auth.users u ON u.id=r.user_id WHERE r.role::text IN ('admin','editor') ORDER BY u.email;
END $function$
;

CREATE OR REPLACE FUNCTION public.governance_set_git_sync_mode(_mode text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
  IF _mode NOT IN ('direct','proposal') THEN RAISE EXCEPTION 'invalid_mode'; END IF;
  UPDATE public.governance_policy SET git_sync_mode=_mode, updated_at=now(), updated_by=auth.uid() WHERE id;
  INSERT INTO public.admin_activity(user_id, action, target, details) VALUES (auth.uid(), 'governance.git_sync_mode', 'governance_policy', 'mode=' || _mode);
  RETURN _mode;
END $function$
;

CREATE OR REPLACE FUNCTION public.governance_set_static_sync_secret(_allow boolean)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
  IF _allow IS NULL THEN RAISE EXCEPTION 'invalid_value' USING ERRCODE='22023'; END IF;
  UPDATE public.governance_policy SET allow_static_sync_secret=_allow, updated_at=now(), updated_by=auth.uid() WHERE id;
  INSERT INTO public.admin_activity(user_id, action, target, details)
  VALUES (auth.uid(), 'governance.static_sync_secret', 'governance_policy', 'allow=' || _allow::text);
  RETURN _allow;
END $function$
;

CREATE OR REPLACE FUNCTION public.guard_last_admin()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if old.role = 'admin' and (tg_op = 'DELETE' or new.role <> 'admin') then
    perform pg_advisory_xact_lock(hashtext('public.user_roles.admins'));
    if not exists (
      select 1 from public.user_roles r join auth.users u on u.id = r.user_id
      where r.role = 'admin' and r.user_id <> old.user_id
        and (u.banned_until is null or u.banned_until <= now())
    ) then
      raise exception 'last_admin' using errcode = 'P0001';
    end if;
  end if;
  return coalesce(new, old);
end $function$
;

CREATE OR REPLACE FUNCTION public.handle_first_admin()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if public.signup_email_allowed(new.email, new.email_confirmed_at is not null) then
    insert into public.user_roles(user_id, role) values (new.id, 'viewer')
    on conflict (user_id) do nothing;
  else
    perform public.audit_record(new.id, 'signup_domain_refused', coalesce(new.email,''), 'denied', 'no role granted');
  end if;
  return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role app_role)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select public.r11_may_inspect(_user_id)
     and exists (select 1 from public.user_roles where user_id = _user_id and role = _role)
     and public.is_not_suspended(_user_id)
     and public.session_policy_ok(_user_id, _role)
$function$
;

CREATE OR REPLACE FUNCTION public.history_date(_v text)
 RETURNS date
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE t text := btrim(coalesce(_v, ''));
BEGIN
  IF t ~ '^\d{4}-\d{2}$' THEN
    RETURN make_date(substr(t, 1, 4)::int, substr(t, 6, 2)::int, 1);
  ELSIF t ~ '^\d{4}-\d{2}-\d{2}' THEN
    RETURN make_date(substr(t, 1, 4)::int, substr(t, 6, 2)::int, substr(t, 9, 2)::int);
  END IF;
  RETURN NULL;
EXCEPTION WHEN others THEN
  RETURN NULL;
END $function$
;

CREATE OR REPLACE FUNCTION public.hold_compliance_report()
 RETURNS TABLE(kind text, item_id text, item_name text, ring text, quadrant text, team_name text, status text, since date)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id=auth.uid()) THEN
    RAISE EXCEPTION 'role holders only' USING ERRCODE='42501';
  END IF;
  RETURN QUERY
  SELECT 'hold_usage', r.id, r.data->>'name', 'hold', r.data->>'quadrant', t.name, u.status, u.since
  FROM public.team_usage u JOIN public.teams t ON t.id=u.team_id JOIN public.radar_items r ON r.id=u.item_id
  WHERE lower(r.data->>'ring')='hold'
  UNION ALL
  SELECT 'assess_no_review', r.id, r.data->>'name', 'assess', r.data->>'quadrant', NULL, NULL, NULL
  FROM public.radar_items r
  WHERE lower(r.data->>'ring')='assess' AND coalesce(btrim(r.data->>'nextReviewDate'),'')='';
END $function$
;

CREATE OR REPLACE FUNCTION public.home_layout_color_valid(v jsonb)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
 SELECT CASE WHEN jsonb_typeof(v)<>'object' THEN false
 WHEN v->>'mode'='token' THEN (v-'mode'-'token')='{}' AND v->>'token' IN ('background','foreground','card','card-foreground','primary','primary-foreground','accent','accent-foreground','muted','muted-foreground','border','destructive')
 WHEN v->>'mode'='custom' THEN (v-'mode'-'light'-'dark')='{}' AND v->>'light' ~ '^#[0-9a-fA-F]{6}$' AND v->>'dark' ~ '^#[0-9a-fA-F]{6}$'
 ELSE false END
$function$
;

CREATE OR REPLACE FUNCTION public.home_layout_default()
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$ SELECT '{"schema":1,"screens":{"entry":{"global":{},"blocks":[{"id":"entry-logo","type":"builtin","visible":true,"removed":false,"order":0,"desktop":{"span":12,"align":"stretch"},"tablet":{"span":12,"align":"stretch"},"mobile":{"span":12,"align":"stretch"},"style":{},"props":{}},{"id":"entry-title","type":"builtin","visible":true,"removed":false,"order":1,"desktop":{"span":12,"align":"stretch"},"tablet":{"span":12,"align":"stretch"},"mobile":{"span":12,"align":"stretch"},"style":{},"props":{}},{"id":"entry-subtitle","type":"builtin","visible":true,"removed":false,"order":2,"desktop":{"span":12,"align":"stretch"},"tablet":{"span":12,"align":"stretch"},"mobile":{"span":12,"align":"stretch"},"style":{},"props":{}},{"id":"entry-choice","type":"builtin","visible":true,"removed":false,"order":3,"desktop":{"span":12,"align":"stretch"},"tablet":{"span":12,"align":"stretch"},"mobile":{"span":12,"align":"stretch"},"style":{},"props":{}},{"id":"entry-signin","type":"builtin","visible":true,"removed":false,"order":4,"desktop":{"span":12,"align":"stretch"},"tablet":{"span":12,"align":"stretch"},"mobile":{"span":12,"align":"stretch"},"style":{},"props":{}},{"id":"entry-guest","type":"builtin","visible":true,"removed":false,"order":5,"desktop":{"span":12,"align":"stretch"},"tablet":{"span":12,"align":"stretch"},"mobile":{"span":12,"align":"stretch"},"style":{},"props":{}}]},"welcome":{"global":{},"blocks":[{"id":"welcome-icon","type":"builtin","visible":true,"removed":false,"order":0,"desktop":{"span":12,"align":"stretch"},"tablet":{"span":12,"align":"stretch"},"mobile":{"span":12,"align":"stretch"},"style":{},"props":{}},{"id":"welcome-title","type":"builtin","visible":true,"removed":false,"order":1,"desktop":{"span":12,"align":"stretch"},"tablet":{"span":12,"align":"stretch"},"mobile":{"span":12,"align":"stretch"},"style":{},"props":{}},{"id":"welcome-intro","type":"builtin","visible":true,"removed":false,"order":2,"desktop":{"span":12,"align":"stretch"},"tablet":{"span":12,"align":"stretch"},"mobile":{"span":12,"align":"stretch"},"style":{},"props":{}},{"id":"ring-adopt","type":"builtin","visible":true,"removed":false,"order":3,"desktop":{"span":3,"align":"stretch"},"tablet":{"span":3,"align":"stretch"},"mobile":{"span":6,"align":"stretch"},"style":{},"props":{}},{"id":"ring-trial","type":"builtin","visible":true,"removed":false,"order":4,"desktop":{"span":3,"align":"stretch"},"tablet":{"span":3,"align":"stretch"},"mobile":{"span":6,"align":"stretch"},"style":{},"props":{}},{"id":"ring-assess","type":"builtin","visible":true,"removed":false,"order":5,"desktop":{"span":3,"align":"stretch"},"tablet":{"span":3,"align":"stretch"},"mobile":{"span":6,"align":"stretch"},"style":{},"props":{}},{"id":"ring-hold","type":"builtin","visible":true,"removed":false,"order":6,"desktop":{"span":3,"align":"stretch"},"tablet":{"span":3,"align":"stretch"},"mobile":{"span":6,"align":"stretch"},"style":{},"props":{}},{"id":"welcome-sections","type":"builtin","visible":true,"removed":false,"order":7,"desktop":{"span":6,"align":"stretch"},"tablet":{"span":6,"align":"stretch"},"mobile":{"span":12,"align":"stretch"},"style":{},"props":{}},{"id":"welcome-latest","type":"builtin","visible":true,"removed":false,"order":8,"desktop":{"span":6,"align":"stretch"},"tablet":{"span":6,"align":"stretch"},"mobile":{"span":12,"align":"stretch"},"style":{},"props":{}},{"id":"welcome-explore","type":"builtin","visible":true,"removed":false,"order":9,"desktop":{"span":12,"align":"stretch"},"tablet":{"span":12,"align":"stretch"},"mobile":{"span":12,"align":"stretch"},"style":{},"props":{}}]},"radar":{"global":{},"blocks":[{"id":"radar-banner","type":"builtin","visible":true,"removed":false,"order":0,"desktop":{"span":12,"align":"stretch"},"tablet":{"span":12,"align":"stretch"},"mobile":{"span":12,"align":"stretch"},"style":{},"props":{}},{"id":"radar-filters","type":"builtin","visible":true,"removed":false,"order":1,"desktop":{"span":12,"align":"stretch"},"tablet":{"span":12,"align":"stretch"},"mobile":{"span":12,"align":"stretch"},"style":{},"props":{}},{"id":"radar-chart","type":"builtin","visible":true,"removed":false,"order":2,"desktop":{"span":12,"align":"stretch"},"tablet":{"span":12,"align":"stretch"},"mobile":{"span":12,"align":"stretch"},"style":{},"props":{}},{"id":"radar-timeline","type":"builtin","visible":false,"removed":false,"order":3,"desktop":{"span":12,"align":"stretch"},"tablet":{"span":12,"align":"stretch"},"mobile":{"span":12,"align":"stretch"},"style":{},"props":{}},{"id":"radar-legend","type":"builtin","visible":true,"removed":false,"order":4,"desktop":{"span":12,"align":"stretch"},"tablet":{"span":12,"align":"stretch"},"mobile":{"span":12,"align":"stretch"},"style":{},"props":{}},{"id":"radar-list","type":"builtin","visible":true,"removed":false,"order":5,"desktop":{"span":3,"align":"stretch"},"tablet":{"span":12,"align":"stretch"},"mobile":{"span":12,"align":"stretch"},"style":{},"props":{}}]}}}'::jsonb $function$
;

CREATE OR REPLACE FUNCTION public.home_layout_read()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
 IF NOT coalesce(public.is_active_admin(auth.uid()),false) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
 RETURN coalesce((SELECT jsonb_build_object('value',value,'updated_at',updated_at) FROM public.radar_config WHERE key='homeLayout'),'{"value":{"draft":null,"published":null,"history":[]},"updated_at":null}'::jsonb);
END $function$
;

CREATE OR REPLACE FUNCTION public.home_layout_save(_layout jsonb, _expected timestamp with time zone, _action text, _version text DEFAULT NULL::text, _confirmation text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE c public.radar_config%ROWTYPE; next jsonb; layout jsonb; history jsonb; at timestamptz:=clock_timestamp(); version_id text:=gen_random_uuid()::text; actor_name text;
BEGIN
 IF NOT coalesce(public.is_active_admin(auth.uid()),false) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
 PERFORM public.feature_require('appearance',auth.uid());
 IF _action NOT IN ('draft','publish','restore','reset','import') THEN RAISE EXCEPTION 'invalid_action'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('homeLayout',0));
 SELECT * INTO c FROM public.radar_config WHERE key='homeLayout' FOR UPDATE;
 IF c.updated_at IS DISTINCT FROM _expected THEN RAISE EXCEPTION 'home_layout_conflict'; END IF;
 next:=coalesce(c.value,'{"draft":null,"published":null,"history":[]}'::jsonb);
 layout:=_layout;
 IF _action='restore' THEN SELECT v->'layout' INTO layout FROM jsonb_array_elements(next->'history') v WHERE v->>'id'=_version; IF layout IS NULL THEN RAISE EXCEPTION 'version_not_found'; END IF; END IF;
 IF _action='reset' THEN IF _confirmation IS DISTINCT FROM 'RESET' THEN RAISE EXCEPTION 'confirmation_required'; END IF; layout:=public.home_layout_default(); END IF;
 IF NOT public.home_layout_valid(layout) THEN RAISE EXCEPTION 'invalid_home_layout'; END IF;
 next:=jsonb_set(next,'{draft}',layout);
 IF _action IN ('publish','restore','reset') THEN
  SELECT left(coalesce(nullif(btrim(raw_user_meta_data->>'full_name'),''), nullif(btrim(raw_user_meta_data->>'name'),''), nullif(btrim(raw_user_meta_data->>'display_name'),'')),120) INTO actor_name FROM auth.users WHERE id=auth.uid();
  IF actor_name ~ '[@<>[:cntrl:]]' THEN actor_name:=NULL; END IF;
  SELECT coalesce(jsonb_agg(v),'[]'::jsonb) INTO history FROM (SELECT v FROM jsonb_array_elements(jsonb_build_array(jsonb_build_object('id',version_id,'actor',auth.uid(),'actorName',actor_name,'at',at,'layout',layout)) || coalesce(next->'history','[]')) WITH ORDINALITY AS e(v,n) ORDER BY n LIMIT 20) x;
  next:=jsonb_set(jsonb_set(next,'{published}',layout),'{history}',history);
 END IF;
 PERFORM set_config('app.home_layout_rpc','yes',true);
 INSERT INTO public.radar_config(key,value,updated_at) VALUES('homeLayout',next,at) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at;
 PERFORM set_config('app.home_layout_rpc','',true);
 PERFORM public.audit_record(auth.uid(),'home_layout.'||_action,'homeLayout','success',version_id);
 RETURN jsonb_build_object('value',next,'updated_at',at);
END $function$
;

CREATE OR REPLACE FUNCTION public.home_layout_valid(v jsonb)
 RETURNS boolean
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE s text; sc jsonb; b jsonb; k text; x jsonb; field text; n numeric; seen text[]; required text[]; id text; url text;
BEGIN
 IF v IS NULL OR jsonb_typeof(v)<>'object' OR (v-'schema'-'screens')<>'{}' OR v->'schema' IS DISTINCT FROM '1'::jsonb OR jsonb_typeof(v->'screens')<>'object' OR ((v->'screens')-'entry'-'welcome'-'radar')<>'{}' THEN RETURN false; END IF;
 FOREACH s IN ARRAY ARRAY['entry','welcome','radar'] LOOP
  sc:=v->'screens'->s;
  IF sc IS NULL OR jsonb_typeof(sc)<>'object' OR (sc-'global'-'blocks')<>'{}' OR jsonb_typeof(sc->'global')<>'object' OR jsonb_typeof(sc->'blocks')<>'array' OR jsonb_array_length(sc->'blocks')>60 THEN RETURN false; END IF;
  required:=CASE s WHEN 'entry' THEN ARRAY['entry-logo','entry-title','entry-subtitle','entry-choice','entry-signin','entry-guest'] WHEN 'welcome' THEN ARRAY['welcome-icon','welcome-title','welcome-intro','ring-adopt','ring-trial','ring-assess','ring-hold','welcome-sections','welcome-latest','welcome-explore'] ELSE ARRAY['radar-banner','radar-filters','radar-chart','radar-timeline','radar-legend','radar-list'] END;
  seen:=ARRAY[]::text[];
  FOR k,x IN SELECT * FROM jsonb_each(sc->'global') LOOP
   IF k IN ('background','primary','accent') THEN IF NOT coalesce(public.home_layout_color_valid(x),false) THEN RETURN false; END IF;
   ELSIF k IN ('headingFont','bodyFont') THEN IF jsonb_typeof(x)<>'string' OR x#>>'{}' NOT IN ('theme','Space Grotesk','DM Sans','Nunito','IBM Plex Mono','Playfair Display','Alexandria','Geist','Sora','JetBrains Mono','Orbitron','IBM Plex Sans Arabic') THEN RETURN false; END IF;
   ELSIF k IN ('maxWidth','spacing','radius') THEN
    IF jsonb_typeof(x)<>'number' THEN RETURN false; END IF; n:=(x#>>'{}')::numeric;
    IF n<>trunc(n) OR n<(CASE k WHEN 'maxWidth' THEN 320 ELSE 0 END) OR n>(CASE k WHEN 'maxWidth' THEN 1920 ELSE 64 END) THEN RETURN false; END IF;
   ELSE RETURN false; END IF;
  END LOOP;
  FOR b IN SELECT * FROM jsonb_array_elements(sc->'blocks') LOOP
   IF NOT (b ?& ARRAY['id','type','visible','removed','order','desktop','tablet','mobile','style','props']) OR jsonb_typeof(b)<>'object' OR (b-'id'-'type'-'visible'-'removed'-'order'-'desktop'-'tablet'-'mobile'-'style'-'props')<>'{}' THEN RETURN false; END IF;
   id:=b->>'id';
   IF id IS NULL OR id !~ '^[a-z][a-z0-9-]{0,79}$' OR id=ANY(seen) OR b->>'type' NOT IN ('builtin','heading','text','button','image','card','stats','latest','callout','divider','spacer') THEN RETURN false; END IF;
   seen:=array_append(seen,id);
   IF (b->>'type'='builtin')<>(id=ANY(required)) THEN RETURN false; END IF;
   IF jsonb_typeof(b->'visible')<>'boolean' OR jsonb_typeof(b->'removed')<>'boolean' OR jsonb_typeof(b->'order')<>'number' THEN RETURN false; END IF;
   n:=(b->>'order')::numeric; IF n<>trunc(n) OR n<0 OR n>59 THEN RETURN false; END IF;
   FOREACH field IN ARRAY ARRAY['desktop','tablet','mobile'] LOOP
    x:=b->field; IF x IS NULL OR jsonb_typeof(x)<>'object' OR NOT (x ?& ARRAY['span','align']) OR (x-'span'-'align')<>'{}' OR jsonb_typeof(x->'span')<>'number' OR x->>'align' NOT IN ('start','center','end','stretch') THEN RETURN false; END IF;
    n:=(x->>'span')::numeric; IF n<>trunc(n) OR n<1 OR n>12 THEN RETURN false; END IF;
   END LOOP;
   IF jsonb_typeof(b->'style')<>'object' OR jsonb_typeof(b->'props')<>'object' THEN RETURN false; END IF;
   FOR k,x IN SELECT * FROM jsonb_each(b->'style') LOOP
    IF k IN ('background','color','borderColor') THEN IF NOT coalesce(public.home_layout_color_valid(x),false) THEN RETURN false; END IF;
    ELSIF k='font' THEN IF jsonb_typeof(x)<>'string' OR x#>>'{}' NOT IN ('theme','Space Grotesk','DM Sans','Nunito','IBM Plex Mono','Playfair Display','Alexandria','Geist','Sora','JetBrains Mono','Orbitron','IBM Plex Sans Arabic') THEN RETURN false; END IF;
    ELSIF k='shadow' THEN IF x#>>'{}' NOT IN ('none','small','medium','large') THEN RETURN false; END IF;
    ELSIF k='fontWeight' THEN IF jsonb_typeof(x)<>'string' OR x#>>'{}' NOT IN ('400','500','600','700','800') THEN RETURN false; END IF;
    ELSIF k='textAlign' THEN IF x#>>'{}' NOT IN ('start','center','end') THEN RETURN false; END IF;
    ELSIF k IN ('borderWidth','radius','padding','margin','fontSize','width','height') THEN
     IF jsonb_typeof(x)<>'number' THEN RETURN false; END IF; n:=(x#>>'{}')::numeric;
     IF n<>trunc(n) OR n<(CASE WHEN k='fontSize' THEN 10 WHEN k IN ('width','height') THEN 44 ELSE 0 END) OR n>(CASE WHEN k='borderWidth' THEN 12 WHEN k IN ('radius','margin') THEN 64 WHEN k IN ('width','height') THEN 1600 ELSE 96 END) THEN RETURN false; END IF;
    ELSE RETURN false; END IF;
   END LOOP;
   FOR k,x IN SELECT * FROM jsonb_each(b->'props') LOOP
    IF k IN ('title','titleAr','text','textAr','label','labelAr','alt') THEN
     IF jsonb_typeof(x)<>'string' OR length(x#>>'{}')>(CASE WHEN k IN ('text','textAr') THEN 4000 ELSE 160 END) OR x#>>'{}' ~ '[<>]' THEN RETURN false; END IF;
    ELSIF k IN ('href','src') THEN
     IF jsonb_typeof(x)<>'string' OR length(x#>>'{}')>1000 THEN RETURN false; END IF;
     url:=x#>>'{}';
     IF url<>'' AND NOT (url ~ '^https://[^[:space:]"<>@]+([/@?#][^[:space:]"<>]*)?$') AND NOT (k='href' AND url IN ('/','/technologies','/history','/compare','/inspector','/timeline','/requests','/trends','/ai-suggest','/dependencies','/reviews','/notifications','/dashboard','/security','/monitoring','/dependency-monitoring','/manage/committee','/manage/integrations','/api-docs','/manage/help')) AND NOT (k='src' AND url ~ '^/brand/logo-[a-z0-9-]{8,64}\.(png|jpe?g|webp)$') THEN RETURN false; END IF;
    ELSIF k='stats' THEN IF x#>>'{}' NOT IN ('rings','sections') THEN RETURN false; END IF;
    ELSIF k='level' THEN IF x#>>'{}' NOT IN ('h1','h2','h3') THEN RETURN false; END IF;
    ELSIF k='limit' THEN IF jsonb_typeof(x)<>'number' THEN RETURN false; END IF; n:=(x#>>'{}')::numeric; IF n<>trunc(n) OR n<1 OR n>20 THEN RETURN false; END IF;
    ELSE RETURN false; END IF;
   END LOOP;
   IF b->>'type'='image' AND (coalesce(b->'props'->>'src','')='' OR btrim(coalesce(b->'props'->>'alt',''))='') THEN RETURN false; END IF;
  END LOOP;
  IF NOT required<@seen THEN RETURN false; END IF;
 END LOOP;
 RETURN true;
EXCEPTION WHEN OTHERS THEN RETURN false;
END $function$
;

CREATE OR REPLACE FUNCTION public.home_layout_write_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
 IF (CASE WHEN TG_OP='DELETE' THEN OLD.key ELSE NEW.key END)='homeLayout' OR (TG_OP='UPDATE' AND OLD.key='homeLayout') THEN
  IF current_user<>'postgres' OR coalesce(current_setting('app.home_layout_rpc',true),'')<>'yes' THEN RAISE EXCEPTION 'home_layout_rpc_required' USING ERRCODE='42501'; END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END $function$
;

CREATE OR REPLACE FUNCTION public.ingest_radar_event(_kind text, _query text, _client text, _results integer DEFAULT NULL::integer)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
declare
  _day date := (now() at time zone 'utc')::date;
  _hour timestamptz := date_trunc('hour', now());
  _salt text; _fp text; _hits int; _new int; _q text := nullif(trim(coalesce(_query, '')), ''); _norm text;
begin
  insert into public.radar_event_daily(day) values (_day) on conflict (day) do nothing;
  if _kind is null or _kind not in ('view', 'search', 'tech')
     or (_kind = 'view' and _q is not null)
     or (_kind = 'search' and (_q is null or length(_q) > 200))
     or (_kind = 'tech' and (_q is null or length(_q) > 120 or not exists (select 1 from public.radar_items_public where id = _q)))
     or (_results is not null and (_kind <> 'search' or _results < 0 or _results > 100000))
     or length(coalesce(_client, '')) > 600 then
    update public.radar_event_daily set rejected = rejected + 1 where day = _day;
    return 'rejected';
  end if;

  insert into public.radar_analytics_salt(day) values (_day) on conflict (day) do nothing;
  select salt into _salt from public.radar_analytics_salt where day = _day;
  _fp := encode(sha256(convert_to(_salt || '|' || coalesce(_client, ''), 'UTF8')), 'hex');
  perform pg_advisory_xact_lock(hashtext(_fp));

  insert into public.radar_event_limits(fingerprint, window_start, hits)
  values (_fp, date_trunc('minute', now()), 1)
  on conflict (fingerprint, window_start) do update set hits = public.radar_event_limits.hits + 1
  returning hits into _hits;
  if _hits > 30 then
    update public.radar_event_daily set throttled = throttled + 1 where day = _day;
    return 'throttled';
  end if;

  if exists (select 1 from public.radar_events where fingerprint = _fp and kind = _kind
             and created_at > now() - interval '30 minutes'
             and (_kind = 'view' or lower(query) = lower(_q))) then
    update public.radar_event_daily set duplicates = duplicates + 1 where day = _day;
    return 'duplicate';
  end if;

  insert into public.radar_events(kind, visitor_id, query, fingerprint) values (_kind, left(_fp, 12), _q, _fp);
  insert into public.radar_event_visitors(day, fingerprint) values (_day, _fp) on conflict do nothing;
  get diagnostics _new = row_count;
  update public.radar_event_daily set
    views = views + (_kind = 'view')::int,
    searches = searches + (_kind = 'search')::int,
    tech_views = tech_views + (_kind = 'tech')::int,
    unique_visitors = unique_visitors + _new
  where day = _day;
  insert into public.radar_event_hourly(hour, views, searches, tech_views)
    values (_hour, (_kind='view')::int, (_kind='search')::int, (_kind='tech')::int)
    on conflict (hour) do update set views = radar_event_hourly.views + excluded.views,
      searches = radar_event_hourly.searches + excluded.searches, tech_views = radar_event_hourly.tech_views + excluded.tech_views;
  if _kind = 'tech' then
    insert into public.radar_item_daily(day, item_id, views) values (_day, _q, 1)
      on conflict (day, item_id) do update set views = radar_item_daily.views + 1;
  end if;
  -- Batch E: zero-result searches keep only normalised text and a daily-salted visitor key.
  if _kind = 'search' and _results = 0 then
    _norm := public.search_query_normalize(_q);
    if public.search_query_storable(_norm) and public.feature_enabled('unmet_searches') then
      insert into public.radar_search_misses(day, query_norm, visitor) values (_day, _norm, left(_fp, 16))
        on conflict (day, query_norm, visitor) do update set hits = radar_search_misses.hits + 1, last_at = now();
    end if;
  end if;

  if random() < 0.05 then
    delete from public.radar_events where created_at < now() - interval '30 days';
    delete from public.radar_event_limits where window_start < now() - interval '1 hour';
    delete from public.radar_event_visitors where day < _day - 1;
    delete from public.radar_analytics_salt where day < _day - 1;
  end if;
  return 'accepted';
end $function$
;

CREATE OR REPLACE FUNCTION public.insights_require_admin()
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
 IF auth.uid() IS NULL OR NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
 IF coalesce((SELECT (value->>'requireAdminMfa')::boolean FROM public.radar_config WHERE key='settings'),false) AND coalesce(auth.jwt()->>'aal','')<>'aal2' THEN RAISE EXCEPTION 'mfa_required' USING ERRCODE='42501'; END IF;
END $function$
;

CREATE OR REPLACE FUNCTION public.integration_audit()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _r jsonb := to_jsonb(COALESCE(NEW, OLD)); _target text; _details text;
BEGIN
  IF TG_TABLE_NAME = 'integration_connectors' THEN _target := _r->>'key'; _details := _r->>'status';
  ELSE _target := _r->>'item_id'; _details := left(concat_ws(' ', _r->>'provider', _r->>'status', _r->>'url'), 400); END IF;
  INSERT INTO admin_activity(user_id, action, target, details, source, outcome, trusted)
  VALUES (auth.uid(), TG_TABLE_NAME || '.' || lower(TG_OP), _target, _details, 'database', 'success', true);
  RETURN COALESCE(NEW, OLD);
END $function$
;

CREATE OR REPLACE FUNCTION public.integration_connectors_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF EXISTS (SELECT 1 FROM jsonb_object_keys(NEW.config) k WHERE k ~* '(secret|token|password|api_?key|private)') THEN
    RAISE EXCEPTION 'secrets_not_allowed_in_config' USING ERRCODE = '22023';
  END IF;
  NEW.updated_at := now(); NEW.updated_by := auth.uid();
  RETURN NEW;
END $function$
;

CREATE OR REPLACE FUNCTION public.is_active_admin(_user_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select (_user_id is not distinct from auth.uid() or public.r11_may_inspect(_user_id))
    and exists (
    select 1 from public.user_roles r join auth.users u on u.id = r.user_id
    where r.user_id = _user_id and r.role = 'admin'
      and (u.banned_until is null or u.banned_until <= now())
  ) and public.session_policy_ok(_user_id, 'admin')
$function$
;

CREATE OR REPLACE FUNCTION public.is_not_suspended(_user_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select public.r11_may_inspect(_user_id)
     and not exists (select 1 from auth.users u where u.id = _user_id and u.banned_until is not null and u.banned_until > now())
$function$
;

CREATE OR REPLACE FUNCTION public.is_role_holder(_user_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select public.r11_may_inspect(_user_id)
     and exists (select 1 from public.user_roles r where r.user_id = _user_id and public.session_policy_ok(_user_id, r.role))
     and public.is_not_suspended(_user_id)
$function$
;

CREATE OR REPLACE FUNCTION public.item_comment_add(_item_id text, _body text, _parent_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  _uid uuid := auth.uid();
  _body text := btrim(coalesce(_body, ''));
  _parent public.item_comments;
  _id uuid;
  _rate jsonb;
  _champion text;
  _champion_id uuid;
  _followers uuid[];
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'sign in required' USING ERRCODE = '42501'; END IF;
  IF char_length(_body) < 1 OR char_length(_body) > 2000 THEN
    RAISE EXCEPTION 'comment must be 1-2000 characters' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.radar_items WHERE id = _item_id) THEN
    RAISE EXCEPTION 'unknown technology' USING ERRCODE = '22023';
  END IF;
  IF _parent_id IS NOT NULL THEN
    SELECT * INTO _parent FROM public.item_comments WHERE id = _parent_id;
    IF NOT FOUND OR _parent.item_id <> _item_id OR _parent.parent_id IS NOT NULL OR _parent.hidden_by IS NOT NULL THEN
      RAISE EXCEPTION 'invalid reply target' USING ERRCODE = '22023';
    END IF;
  END IF;
  _rate := public.api_rate_hit_window(encode(sha256(convert_to(_uid::text, 'UTF8')), 'hex'), 'item_comment', 10, 3600);
  IF NOT coalesce((_rate->>'allowed')::boolean, false) THEN
    RAISE EXCEPTION 'rate limit reached: 10 comments per hour' USING ERRCODE = '54000';
  END IF;
  INSERT INTO public.item_comments(item_id, user_id, body, parent_id)
  VALUES (_item_id, _uid, _body, _parent_id) RETURNING id INTO _id;
  PERFORM public.audit_record(_uid, 'item_comment.add', _item_id, 'success', _id::text);
  IF _parent_id IS NULL THEN
    SELECT array_agg(f.user_id) INTO _followers
    FROM public.user_follows f
    WHERE _item_id = ANY(f.item_ids) AND f.user_id <> _uid;
    IF _followers IS NOT NULL THEN
      PERFORM public.notify_users(_followers, 'discussion:'||_id::text, 'discussion', _item_id,
        'New question on '||_item_id, '');
    END IF;
  END IF;
  SELECT data->>'techChampion' INTO _champion FROM public.radar_items WHERE id = _item_id;
  IF nullif(btrim(_champion), '') IS NOT NULL AND strpos(lower(_body), '@'||lower(btrim(_champion))) > 0 THEN
    SELECT id INTO _champion_id FROM auth.users
    WHERE lower(split_part(email, '@', 1)) = lower(btrim(_champion)) AND id <> _uid
    LIMIT 1;
    IF _champion_id IS NOT NULL THEN
      PERFORM public.notify_users(array[_champion_id], 'discussion-mention:'||_id::text, 'discussion', _item_id,
        'You were mentioned on '||_item_id, '');
    END IF;
  END IF;
  RETURN _id;
END $function$
;

CREATE OR REPLACE FUNCTION public.item_comment_edit(_id uuid, _body text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  _uid uuid := auth.uid();
  _body text := btrim(coalesce(_body, ''));
  _c public.item_comments;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'sign in required' USING ERRCODE = '42501'; END IF;
  IF char_length(_body) < 1 OR char_length(_body) > 2000 THEN
    RAISE EXCEPTION 'comment must be 1-2000 characters' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO _c FROM public.item_comments WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'unknown comment' USING ERRCODE = '22023'; END IF;
  IF _c.user_id <> _uid THEN RAISE EXCEPTION 'only the author can edit' USING ERRCODE = '42501'; END IF;
  IF _c.hidden_by IS NOT NULL THEN RAISE EXCEPTION 'hidden comments cannot be edited' USING ERRCODE = '42501'; END IF;
  IF _c.created_at < now() - interval '15 minutes' THEN
    RAISE EXCEPTION 'edit window closed' USING ERRCODE = '42501';
  END IF;
  UPDATE public.item_comments SET body = _body, edited_at = now() WHERE id = _id;
END $function$
;

CREATE OR REPLACE FUNCTION public.item_comment_hide(_id uuid, _reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  _uid uuid := auth.uid();
  _reason text := btrim(coalesce(_reason, ''));
BEGIN
  IF _uid IS NULL OR NOT public.is_active_admin(_uid) THEN
    RAISE EXCEPTION 'admins only' USING ERRCODE = '42501';
  END IF;
  IF char_length(_reason) < 3 OR char_length(_reason) > 200 THEN
    RAISE EXCEPTION 'reason must be 3-200 characters' USING ERRCODE = '22023';
  END IF;
  UPDATE public.item_comments SET hidden_by = _uid, hidden_reason = _reason
  WHERE id = _id AND hidden_by IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'unknown or already hidden comment' USING ERRCODE = '22023'; END IF;
  PERFORM public.audit_record(_uid, 'item_comment.hide', _id::text, 'success', _reason);
END $function$
;

CREATE OR REPLACE FUNCTION public.item_comment_unhide(_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  _uid uuid := auth.uid();
BEGIN
  IF _uid IS NULL OR NOT public.is_active_admin(_uid) THEN
    RAISE EXCEPTION 'admins only' USING ERRCODE = '42501';
  END IF;
  UPDATE public.item_comments SET hidden_by = NULL, hidden_reason = NULL
  WHERE id = _id AND hidden_by IS NOT NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'unknown or visible comment' USING ERRCODE = '22023'; END IF;
  PERFORM public.audit_record(_uid, 'item_comment.unhide', _id::text, 'success', NULL);
END $function$
;

CREATE OR REPLACE FUNCTION public.log_client_signin()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _uid uuid := auth.uid();
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'not signed in' USING ERRCODE = '42501'; END IF;
  IF EXISTS (SELECT 1 FROM admin_activity WHERE user_id = _uid AND action = 'sign_in' AND created_at > now() - interval '10 minutes') THEN RETURN; END IF;
  INSERT INTO admin_activity(user_id, email, action, source, trusted)
  VALUES (_uid, (SELECT email FROM auth.users WHERE id = _uid), 'sign_in', 'client', false);
END $function$
;

CREATE OR REPLACE FUNCTION public.log_radar_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  _uid uuid := auth.uid();
  _email text;
  _target text;
  _details text;
  _action text := TG_TABLE_NAME || '.' || lower(TG_OP);
  _reason text;
BEGIN
  SELECT email INTO _email FROM auth.users WHERE id = _uid;
  IF TG_TABLE_NAME = 'radar_items' THEN
    _target := COALESCE((CASE WHEN TG_OP = 'DELETE' THEN OLD.data ELSE NEW.data END)->>'name',
                        CASE WHEN TG_OP = 'DELETE' THEN OLD.id ELSE NEW.id END);
    IF TG_OP = 'UPDATE' THEN
      IF OLD.data = NEW.data THEN RETURN NEW; END IF;
      IF OLD.data->>'ring' IS DISTINCT FROM NEW.data->>'ring' THEN
        _action := 'radar_items.ring_move';
        _reason := NULLIF(trim(COALESCE(NEW.data->'history'->-1->>'note', NEW.data->'history'->-1->>'noteAr', '')), '');
        IF jsonb_array_length(COALESCE(NEW.data->'history','[]'::jsonb)) <= jsonb_array_length(COALESCE(OLD.data->'history','[]'::jsonb)) THEN
          _reason := NULL;
        END IF;
        _details := concat_ws(' · ',
          coalesce(OLD.data->>'ring','') || ' → ' || coalesce(NEW.data->>'ring',''),
          CASE WHEN OLD.data->>'quadrant' IS DISTINCT FROM NEW.data->>'quadrant' THEN 'quadrant: '||coalesce(OLD.data->>'quadrant','')||' → '||coalesce(NEW.data->>'quadrant','') END,
          'Reason: ' || COALESCE(left(_reason, 300), 'not given'));
      ELSE
        _details := CASE WHEN OLD.data->>'quadrant' IS DISTINCT FROM NEW.data->>'quadrant' THEN 'quadrant: '||coalesce(OLD.data->>'quadrant','')||' → '||coalesce(NEW.data->>'quadrant','') END;
      END IF;
    END IF;
  ELSE
    _target := CASE WHEN TG_OP = 'DELETE' THEN OLD.key ELSE NEW.key END;
    IF TG_OP = 'UPDATE' AND OLD.value = NEW.value THEN RETURN NEW; END IF;
  END IF;
  INSERT INTO public.admin_activity(user_id, email, action, target, details)
  VALUES (_uid, _email, _action, _target, NULLIF(_details, ''));
  RETURN COALESCE(NEW, OLD);
END $function$
;

CREATE OR REPLACE FUNCTION public.log_role_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare _actor uuid := auth.uid(); _row public.user_roles;
begin
  _row := coalesce(new, old);
  insert into public.admin_activity(user_id, email, action, target, details)
  values (_actor, (select email from auth.users where id = _actor),
          'role_' || lower(tg_op), _row.user_id::text,
          case tg_op when 'UPDATE' then old.role::text || ' -> ' || new.role::text else _row.role::text end);
  return _row;
end $function$
;

CREATE OR REPLACE FUNCTION public.notifications_mark_read(_ids bigint[])
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _n integer;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_signed_in' USING ERRCODE = '42501'; END IF;
  UPDATE notifications SET read_at = now() WHERE user_id = auth.uid() AND read_at IS NULL AND (_ids IS NULL OR id = ANY(_ids));
  GET DIAGNOSTICS _n = ROW_COUNT; RETURN _n;
END $function$
;

CREATE OR REPLACE FUNCTION public.notify_enqueue(_key text, _kind text, _item text, _en text, _ar text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _o notification_outbox;
BEGIN
  INSERT INTO notification_outbox(event_key, kind, item_id, payload)
  VALUES (_key, _kind, _item, jsonb_build_object('title_en', _en, 'title_ar', _ar))
  ON CONFLICT (event_key) DO NOTHING RETURNING * INTO _o;
  IF _o.id IS NOT NULL THEN PERFORM notify_process(_o); END IF;
END $function$
;

CREATE OR REPLACE FUNCTION public.notify_fanout(_o notification_outbox)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _n integer;
BEGIN
  INSERT INTO notifications(user_id, outbox_id, dedupe_key, kind, item_id, title_en, title_ar, delivery, email_status)
  SELECT f.user_id, _o.id, _o.event_key, _o.kind, _o.item_id,
         left(_o.payload->>'title_en', 300), left(_o.payload->>'title_ar', 300),
         CASE WHEN COALESCE(p.instant, true) THEN 'instant' ELSE 'digest' END,
         CASE WHEN COALESCE(p.email_requested, false) THEN 'unavailable' ELSE 'not_requested' END
  FROM user_follows f
  JOIN user_roles r ON r.user_id = f.user_id
  LEFT JOIN notification_preferences p ON p.user_id = f.user_id
  WHERE (_o.kind = 'edition' OR _o.item_id = ANY(f.item_ids))
    AND NOT COALESCE(p.unsubscribed_all, false)
    AND (p.user_id IS NULL OR _o.kind = ANY(p.kinds))
    AND (_o.item_id IS NULL OR p.user_id IS NULL OR NOT (_o.item_id = ANY(p.muted_item_ids)))
    AND (_o.kind = 'edition' OR cardinality(f.item_ids) > 0)
  ON CONFLICT (user_id, dedupe_key) DO NOTHING;
  GET DIAGNOSTICS _n = ROW_COUNT;
  RETURN _n;
END $function$
;

CREATE OR REPLACE FUNCTION public.notify_on_change_event()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _b jsonb := NEW.before; _a jsonb := NEW.after; _name text; _name_ar text; _kind text; _en text; _ar text;
BEGIN
  _name := COALESCE(_a->>'name', _b->>'name', NEW.item_id);
  _name_ar := COALESCE(NULLIF(_a->>'nameAr',''), NULLIF(_b->>'nameAr',''), _name);
  IF _a IS NULL THEN _kind := 'removed'; _en := _name || ' was removed from the radar'; _ar := 'تمت إزالة ' || _name_ar || ' من الرادار';
  ELSIF _b IS NULL THEN RETURN NEW;
  ELSIF (_a->>'ring') IS DISTINCT FROM (_b->>'ring') THEN _kind := 'ring'; _en := _name || ' moved to ' || (_a->>'ring'); _ar := 'انتقلت ' || _name_ar || ' إلى ' || (_a->>'ring');
  ELSIF (_a->>'quadrant') IS DISTINCT FROM (_b->>'quadrant') THEN _kind := 'section'; _en := _name || ' moved to another section'; _ar := 'انتقلت ' || _name_ar || ' إلى قسم آخر';
  ELSIF (_a->>'securityStatus') IS DISTINCT FROM (_b->>'securityStatus') THEN _kind := 'security'; _en := _name || ' security approval changed'; _ar := 'تغيّرت الموافقة الأمنية لـ ' || _name_ar;
  ELSIF (_a->>'status') IS DISTINCT FROM (_b->>'status') THEN _kind := 'status'; _en := _name || ' status changed'; _ar := 'تغيّرت حالة ' || _name_ar;
  ELSE _kind := 'updated'; _en := _name || ' was updated'; _ar := 'تم تحديث ' || _name_ar;
  END IF;
  PERFORM notify_enqueue('change:' || NEW.id, _kind, NEW.item_id, _en, _ar);
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN RETURN NEW; -- never block a radar write because of notifications
END $function$
;

CREATE OR REPLACE FUNCTION public.notify_on_publication()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF NEW.status = 'published' AND OLD.status IS DISTINCT FROM 'published' THEN
    PERFORM notify_enqueue('edition:' || NEW.id, 'edition', NULL,
      'Radar edition ' || COALESCE(NEW.edition::text, '') || ' published: ' || NEW.title,
      'نُشر إصدار الرادار ' || COALESCE(NEW.edition::text, '') || ': ' || NEW.title);
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN RETURN NEW;
END $function$
;

CREATE OR REPLACE FUNCTION public.notify_process(_o notification_outbox)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  BEGIN
    PERFORM notify_fanout(_o);
    UPDATE notification_outbox SET processed_at = now(), attempts = attempts + 1, last_error = NULL WHERE id = _o.id;
  EXCEPTION WHEN OTHERS THEN
    UPDATE notification_outbox SET attempts = attempts + 1, last_error = left(SQLERRM, 300) WHERE id = _o.id;
  END;
END $function$
;

CREATE OR REPLACE FUNCTION public.notify_request_owner(_r technology_requests, _key text, _en text, _ar text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
 IF _r.user_id IS NULL OR NOT public.can_access_request(_r.user_id, _r.id) THEN RETURN; END IF;
 PERFORM public.notify_users(ARRAY[_r.user_id], _key, 'request_stage', NULL, _en, _ar);
 UPDATE public.notification_outbox SET payload = payload || jsonb_build_object('title_ar', left(_ar,300), 'request_id', _r.id) WHERE event_key=_key;
 UPDATE public.notifications SET title_ar = left(_ar,300), request_id = _r.id WHERE dedupe_key=_key AND user_id=_r.user_id;
END $function$
;

CREATE OR REPLACE FUNCTION public.notify_request_stage_change_f5()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
 RETURN NEW;
END $function$
;

CREATE OR REPLACE FUNCTION public.notify_retry_pending()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _o notification_outbox; _c integer := 0;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  FOR _o IN SELECT * FROM notification_outbox WHERE processed_at IS NULL AND attempts < 5 ORDER BY id LIMIT 200 FOR UPDATE SKIP LOCKED LOOP
    PERFORM notify_process(_o); _c := _c + 1;
  END LOOP;
  RETURN _c;
END $function$
;

CREATE OR REPLACE FUNCTION public.notify_users(_user_ids uuid[], _key text, _kind text, _item text, _en text, _ar text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _outbox bigint;
BEGIN
 IF _kind NOT IN ('request_stage','account_security','board','discussion','team_hold','committee','ops_alert') THEN RAISE EXCEPTION 'Unsupported notification kind'; END IF;
 INSERT INTO public.notification_outbox(event_key,kind,item_id,payload,processed_at,attempts)
 VALUES (_key,_kind,_item,jsonb_build_object('title_en',left(_en,300),'title_ar',''),now(),1)
 ON CONFLICT(event_key) DO NOTHING RETURNING id INTO _outbox;
 IF _outbox IS NULL THEN SELECT id INTO _outbox FROM public.notification_outbox WHERE event_key=_key; END IF;
 INSERT INTO public.notifications(user_id,outbox_id,dedupe_key,kind,item_id,title_en,title_ar,delivery,email_status)
 SELECT DISTINCT u.id,_outbox,_key,_kind,_item,left(_en,300),'',
   CASE WHEN coalesce(p.instant,true) THEN 'instant' ELSE 'digest' END,
   CASE WHEN coalesce(p.email_requested,false) THEN 'unavailable' ELSE 'not_requested' END
 FROM unnest(_user_ids) AS u(id)
 LEFT JOIN public.notification_preferences p ON p.user_id=u.id
 WHERE u.id IS NOT NULL AND NOT coalesce(p.unsubscribed_all,false)
 ON CONFLICT(user_id,dedupe_key) DO NOTHING;
END $function$
;

CREATE OR REPLACE FUNCTION public.operational_health()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE r jsonb;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  SELECT jsonb_build_object(
    'ai_ok_24h', (SELECT count(*) FROM ai_usage WHERE started_at > now()-interval '24 hours' AND status='ok'),
    'ai_failed_24h', (SELECT count(*) FROM ai_usage WHERE started_at > now()-interval '24 hours' AND status NOT IN ('ok','pending','started')),
    'ai_last_error', (SELECT jsonb_build_object('at', started_at, 'code', left(error_code,200)) FROM ai_usage
        WHERE error_code IS NOT NULL ORDER BY started_at DESC LIMIT 1),
    'ai_errors_24h', (SELECT coalesce(jsonb_agg(x ORDER BY x.n DESC), '[]') FROM (
        SELECT left(coalesce(error_code, status), 120) AS code, kind, count(*) AS n, max(started_at) AS last_at
        FROM ai_usage WHERE started_at > now()-interval '24 hours' AND status NOT IN ('ok','pending','started')
        GROUP BY 1, 2) x),
    'outbox_pending', (SELECT count(*) FROM notification_outbox WHERE processed_at IS NULL),
    'outbox_failing', (SELECT count(*) FROM notification_outbox WHERE processed_at IS NULL AND last_error IS NOT NULL),
    'last_monthly_review', (SELECT max(created_at) FROM ai_suggestions WHERE period IS NOT NULL),
    'last_snapshot', (SELECT max(created_at) FROM radar_snapshots),
    'last_edition', (SELECT max(published_at) FROM radar_publications WHERE published_at IS NOT NULL),
    'oldest_raw_event', (SELECT min(created_at) FROM radar_events),
    'raw_events', (SELECT count(*) FROM radar_events),
    'last_item_change', (SELECT max(updated_at) FROM radar_items),
    'items', (SELECT count(*) FROM radar_items),
    'public_items', (SELECT count(*) FROM radar_items_public),
    'reviews_overdue', (SELECT count(*) FROM technology_stewardship WHERE next_review < now()),
    'db_size_mb', round(pg_database_size(current_database()) / 1048576.0)
  ) INTO r;
  RETURN r;
END $function$
;

CREATE OR REPLACE FUNCTION public.ops_access()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT auth.uid() IS NOT NULL AND public.feature_allowed('ops_monitoring', auth.uid())
    AND public.security_is_viewer(auth.uid())
$function$
;

CREATE OR REPLACE FUNCTION public.ops_capture_integration_failure()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  _cat text; _sev text; _module text; _code text;
BEGIN
  IF NOT public.feature_enabled('ops_monitoring') THEN RETURN NEW; END IF;
  IF TG_TABLE_NAME = 'ai_usage' THEN
    IF NEW.status NOT IN ('error','timeout') OR OLD.status = NEW.status THEN RETURN NEW; END IF;
    _code := CASE WHEN NEW.status = 'timeout' THEN 'timeout' ELSE coalesce(NEW.error_code, 'error') END;
    IF _code ~ '(quota|limit|blocked|budget|unpriced|disabled|cancel)' THEN RETURN NEW; END IF;
    _cat := 'ai_provider'; _sev := 'medium'; _module := 'ai:' || left(coalesce(NEW.kind, 'unknown'), 40);
  ELSIF TG_TABLE_NAME = 'webhook_deliveries' THEN
    IF NEW.status NOT IN ('failed','dead') OR OLD.status IS NOT DISTINCT FROM NEW.status AND NEW.status = 'dead' THEN RETURN NEW; END IF;
    _code := coalesce(NEW.last_error, 'failed');
    _cat := 'webhook'; _sev := CASE WHEN NEW.status = 'dead' THEN 'high' ELSE 'low' END;
    _module := 'webhook:delivery';
  ELSIF TG_TABLE_NAME = 'digest_email_sends' THEN
    IF NEW.code IN ('ok','pending','no_email','no_recipients') THEN RETURN NEW; END IF;
    _code := NEW.code;
    _cat := 'email'; _sev := CASE WHEN NEW.code = 'not_configured' THEN 'low' ELSE 'medium' END;
    _module := 'email:weekly_digest';
  ELSE
    RETURN NEW;
  END IF;
  _code := CASE WHEN lower(_code) ~ '^[a-z0-9_]{1,40}$' THEN lower(_code) ELSE 'failed' END;
  BEGIN
    PERFORM public.ops_error_record(md5(_cat || '|' || _module || '|' || _code), _cat, _sev,
      'production', '', _module, _cat || ' failure: ' || _code, '', 'server', NULL);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'ops_capture_integration_failure skipped';
  END;
  RETURN NEW;
END $function$
;

CREATE OR REPLACE FUNCTION public.ops_error_record(_fingerprint text, _category text, _severity text, _environment text, _app_version text, _module text, _message text, _stack text, _trust text, _request_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  _clean text := left(regexp_replace(coalesce(_message, ''),
    '(bearer\s+)?(rk_|sb_secret_|sb_publishable_|sk-|gsk_|eyJ)[A-Za-z0-9._-]{6,}', '[redacted]', 'gi'), 500);
  _st text := left(regexp_replace(coalesce(_stack, ''),
    '(bearer\s+)?(rk_|sb_secret_|sb_publishable_|sk-|gsk_|eyJ)[A-Za-z0-9._-]{6,}', '[redacted]', 'gi'), 4000);
  _id uuid;
  _inserted boolean;
  _prev text;
BEGIN
  _clean := regexp_replace(_clean, '[\w.+-]+@[\w-]+\.[\w.-]+', '[email]', 'g');
  _st := regexp_replace(_st, '[\w.+-]+@[\w-]+\.[\w.-]+', '[email]', 'g');
  IF _clean = '' THEN _clean := 'unknown error'; END IF;
  SELECT g.status INTO _prev FROM public.ops_error_groups g WHERE g.fingerprint = _fingerprint;
  INSERT INTO public.ops_error_groups AS g (fingerprint, category, severity, environment, app_version,
    module, message, stack, trust, last_request_id)
  VALUES (_fingerprint, _category, _severity, lower(left(coalesce(nullif(_environment,''),'production'),20)),
    left(coalesce(_app_version, ''), 40), left(coalesce(nullif(btrim(_module), ''), 'unknown'), 120),
    _clean, _st, _trust,
    CASE WHEN _request_id ~ '^[A-Za-z0-9._:-]{1,100}$' THEN _request_id END)
  ON CONFLICT (fingerprint) DO UPDATE SET
    occurrences = g.occurrences + 1,
    last_seen = now(),
    last_request_id = coalesce(EXCLUDED.last_request_id, g.last_request_id),
    app_version = EXCLUDED.app_version,
    -- server evidence outranks client reports; severity only escalates
    trust = CASE WHEN g.trust = 'server' OR EXCLUDED.trust = 'server' THEN 'server' ELSE 'client_reported' END,
    severity = CASE WHEN array_position(ARRAY['low','medium','high','critical'], EXCLUDED.severity)
        > array_position(ARRAY['low','medium','high','critical'], g.severity) THEN EXCLUDED.severity ELSE g.severity END,
    -- a resolved error that recurs is a regression and reopens; ignored stays ignored
    status = CASE WHEN g.status = 'resolved' THEN 'new' ELSE g.status END
  RETURNING g.id, (g.xmax = 0) INTO _id, _inserted;
  INSERT INTO public.ops_error_daily(group_id, day, n) VALUES (_id, (now() AT TIME ZONE 'utc')::date, 1)
    ON CONFLICT (group_id, day) DO UPDATE SET n = public.ops_error_daily.n + 1;
  IF _severity = 'critical' AND (_inserted OR _prev = 'resolved') THEN
    PERFORM public.ops_notify_admins('ops:error:' || _fingerprint || ':' || CASE WHEN _inserted THEN 'new'
      ELSE 'reopen:' || to_char(now(), 'YYYYMMDD') END, _id::text,
      'New critical error in ' || left(coalesce(nullif(btrim(_module), ''), 'unknown'), 80));
  END IF;
  RETURN jsonb_build_object('id', _id, 'new', _inserted);
END $function$
;

CREATE OR REPLACE FUNCTION public.ops_error_set_status(_id uuid, _status text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _old text;
BEGIN
  PERFORM public.ops_require_admin();
  IF _status IS NULL OR _status NOT IN ('new','acknowledged','resolved','ignored') THEN
    RAISE EXCEPTION 'invalid_status' USING ERRCODE = '22023';
  END IF;
  SELECT g.status INTO _old FROM public.ops_error_groups g WHERE g.id = _id FOR UPDATE;
  IF _old IS NULL THEN RAISE EXCEPTION 'not_found' USING ERRCODE = '22023'; END IF;
  IF _old = _status THEN RETURN; END IF;
  UPDATE public.ops_error_groups SET status = _status, status_by = auth.uid(), status_at = now()
    WHERE id = _id;
  INSERT INTO public.admin_activity(user_id, email, action, target, details, source, outcome)
  VALUES (auth.uid(), (SELECT email FROM auth.users WHERE id = auth.uid()),
    'monitoring.error_status', _id::text, _old || ' -> ' || _status, 'database', 'success');
END $function$
;

CREATE OR REPLACE FUNCTION public.ops_errors_search(_from timestamp with time zone DEFAULT NULL::timestamp with time zone, _to timestamp with time zone DEFAULT NULL::timestamp with time zone, _severities text[] DEFAULT NULL::text[], _categories text[] DEFAULT NULL::text[], _statuses text[] DEFAULT NULL::text[], _module text DEFAULT NULL::text, _environment text DEFAULT NULL::text, _q text DEFAULT NULL::text, _id uuid DEFAULT NULL::uuid, _limit integer DEFAULT 25, _offset integer DEFAULT 0)
 RETURNS TABLE(id uuid, fingerprint text, category text, severity text, environment text, app_version text, module text, message text, stack text, trust text, last_request_id text, occurrences bigint, first_seen timestamp with time zone, last_seen timestamp with time zone, status text, status_at timestamp with time zone, total bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  _admin boolean := public.ops_require();
  _t timestamptz := least(coalesce(_to, now() + interval '1 minute'), now() + interval '1 day');
  _f timestamptz := greatest(coalesce(_from, _t - interval '7 days'), _t - interval '31 days');
  _lim integer := least(greatest(coalesce(_limit, 25), 1), 100);
  _off integer := least(greatest(coalesce(_offset, 0), 0), 5000);
  _qq text := nullif(left(btrim(coalesce(_q, '')), 100), '');
  _mod text := nullif(left(btrim(coalesce(_module, '')), 120), '');
BEGIN
  RETURN QUERY
  SELECT g.id, g.fingerprint, g.category, g.severity, g.environment, g.app_version, g.module,
    g.message, CASE WHEN _admin THEN g.stack ELSE ''::text END, g.trust, g.last_request_id,
    g.occurrences, g.first_seen, g.last_seen, g.status, g.status_at, count(*) OVER ()
  FROM public.ops_error_groups g
  WHERE g.last_seen >= _f AND g.first_seen < _t
    AND (_id IS NULL OR g.id = _id)
    AND (_severities IS NULL OR cardinality(_severities) = 0 OR g.severity = ANY(_severities))
    AND (_categories IS NULL OR cardinality(_categories) = 0 OR g.category = ANY(_categories))
    AND (_statuses IS NULL OR cardinality(_statuses) = 0 OR g.status = ANY(_statuses))
    AND (_environment IS NULL OR g.environment = left(_environment, 20))
    AND (_mod IS NULL OR g.module ILIKE '%' || replace(replace(replace(_mod, '\', '\\'), '%', '\%'), '_', '\_') || '%')
    AND (_qq IS NULL OR concat_ws(' ', g.message, g.module, g.fingerprint, g.last_request_id)
      ILIKE '%' || replace(replace(replace(_qq, '\', '\\'), '%', '\%'), '_', '\_') || '%')
  ORDER BY g.last_seen DESC, g.id LIMIT _lim OFFSET _off;
END $function$
;

CREATE OR REPLACE FUNCTION public.ops_errors_summary(_from timestamp with time zone DEFAULT NULL::timestamp with time zone, _to timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  _admin boolean := public.ops_require();
  _t timestamptz := least(coalesce(_to, now() + interval '1 minute'), now() + interval '1 day');
  _f timestamptz := greatest(coalesce(_from, _t - interval '7 days'), _t - interval '31 days');
  _out jsonb;
BEGIN
  WITH d AS MATERIALIZED (
    SELECT g.id, g.module, g.message, g.category, g.severity, g.status, g.first_seen, g.last_seen,
      x.day, x.n
    FROM public.ops_error_daily x JOIN public.ops_error_groups g ON g.id = x.group_id
    WHERE x.day >= (_f AT TIME ZONE 'utc')::date AND x.day <= (_t AT TIME ZONE 'utc')::date
  ), grp2 AS MATERIALIZED (
    SELECT d.id, d.module, d.message, d.category, d.severity, d.status, d.first_seen, d.last_seen,
      sum(d.n) AS n
    FROM d GROUP BY 1,2,3,4,5,6,7,8
  )
  SELECT jsonb_build_object(
    'from', _f, 'to', _t,
    'total', coalesce((SELECT sum(g.n) FROM grp2 g), 0),
    'groups', (SELECT count(*) FROM grp2),
    'criticalHigh', coalesce((SELECT sum(g.n) FROM grp2 g WHERE g.severity IN ('critical','high')), 0),
    'newGroups', (SELECT count(*) FROM grp2 g WHERE g.first_seen >= _f),
    'byStatus', coalesce((SELECT jsonb_object_agg(s.st, s.c) FROM
        (SELECT g.status AS st, count(*) c FROM grp2 g GROUP BY 1) s), '{}'::jsonb),
    'byModule', coalesce((SELECT jsonb_agg(jsonb_build_object('module', m.md, 'count', m.c) ORDER BY m.c DESC, m.md) FROM
        (SELECT g.module AS md, sum(g.n) c FROM grp2 g GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 10) m), '[]'::jsonb),
    'daily', coalesce((SELECT jsonb_agg(jsonb_build_object('day', x.dy, 'count', x.c) ORDER BY x.dy) FROM
        (SELECT d.day AS dy, sum(d.n) c FROM d GROUP BY 1) x), '[]'::jsonb),
    'frequent', coalesce((SELECT jsonb_agg(jsonb_build_object('id', f.id, 'module', f.module,
        'message', f.message, 'severity', f.severity, 'status', f.status, 'count', f.n) ORDER BY f.n DESC) FROM
        (SELECT * FROM grp2 g ORDER BY g.n DESC, g.last_seen DESC LIMIT 8) f), '[]'::jsonb),
    'recentCritical', coalesce((SELECT jsonb_agg(jsonb_build_object('id', r.id, 'module', r.module,
        'message', r.message, 'severity', r.severity, 'status', r.status, 'lastSeen', r.last_seen) ORDER BY r.last_seen DESC) FROM
        (SELECT * FROM grp2 g WHERE g.severity IN ('critical','high') ORDER BY g.last_seen DESC LIMIT 8) r), '[]'::jsonb),
    'isAdmin', _admin
  ) INTO _out;
  RETURN _out;
END $function$
;

CREATE OR REPLACE FUNCTION public.ops_health_record(_service text, _status text, _latency integer, _code text, _source text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  _label text; _notify boolean; _fail_t integer; _rec_t integer;
  _cur text; _fails integer; _succ integer; _fcount bigint;
  _lsucc timestamptz; _lfail timestamptz; _lcode text; _llat integer; _open uuid;
  _bad boolean := _status IN ('degraded','down');
  _good boolean := _status = 'operational';
  _code_ok text := CASE WHEN _code ~ '^[a-z0-9_]{1,40}$' THEN _code END;
  _event text := NULL;
  _inc uuid;
BEGIN
  SELECT s.label, s.notify, s.fail_threshold, s.recover_threshold INTO _label, _notify, _fail_t, _rec_t
    FROM public.ops_services s WHERE s.key = _service;
  IF _label IS NULL THEN RAISE EXCEPTION 'unknown_service' USING ERRCODE = '22023'; END IF;
  IF _status IS NULL OR _status NOT IN ('operational','degraded','down','unknown') THEN
    RAISE EXCEPTION 'invalid_status' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.ops_health_checks(service, status, latency_ms, error_code, source)
  VALUES (_service, _status, CASE WHEN _latency BETWEEN 0 AND 600000 THEN _latency END, _code_ok,
    CASE WHEN _source IN ('scheduled','manual','passive') THEN _source ELSE 'scheduled' END);
  INSERT INTO public.ops_service_state(service) VALUES (_service) ON CONFLICT DO NOTHING;
  SELECT t.status, t.consecutive_failures, t.consecutive_successes, t.failure_count, t.last_success_at,
      t.last_failure_at, t.last_error_code, t.last_latency_ms, t.open_incident
    INTO _cur, _fails, _succ, _fcount, _lsucc, _lfail, _lcode, _llat, _open
    FROM public.ops_service_state t WHERE t.service = _service FOR UPDATE;

  IF _status <> 'unknown' THEN _llat := _latency; END IF;
  IF _bad THEN
    _fails := _fails + 1; _succ := 0; _fcount := _fcount + 1; _lfail := now();
    _lcode := coalesce(_code_ok, _lcode);
  ELSIF _good THEN
    _succ := _succ + 1; _fails := 0; _lsucc := now();
  END IF;

  PERFORM set_config('app.ops_write', 'on', true);
  IF _bad AND _open IS NULL AND _fails >= _fail_t THEN
    INSERT INTO public.ops_incidents(service, started_at, worst_status, last_error_code, failed_checks)
    VALUES (_service, now(), _status, _code_ok, _fails) RETURNING id INTO _inc;
    _open := _inc;
    _event := 'start';
  ELSIF _bad AND _open IS NOT NULL THEN
    UPDATE public.ops_incidents SET failed_checks = failed_checks + 1,
      last_error_code = coalesce(_code_ok, last_error_code),
      worst_status = CASE WHEN _status = 'down' THEN 'down' ELSE worst_status END
    WHERE id = _open;
  ELSIF _good AND _open IS NOT NULL AND _succ >= _rec_t THEN
    UPDATE public.ops_incidents SET ended_at = now() WHERE id = _open;
    _inc := _open;
    _open := NULL;
    _event := 'recovered';
  END IF;
  PERFORM set_config('app.ops_write', 'off', true);

  -- displayed status follows the thresholds: a single blip doesn't flip an operational service
  IF _open IS NOT NULL THEN
    _cur := CASE WHEN _bad THEN _status ELSE 'degraded' END;
  ELSIF _good THEN
    _cur := 'operational';
  ELSIF _bad AND _cur = 'unknown' THEN
    _cur := _status;
  END IF;

  UPDATE public.ops_service_state SET status = _cur,
    consecutive_failures = _fails, consecutive_successes = _succ, failure_count = _fcount,
    last_checked_at = now(), last_success_at = _lsucc, last_failure_at = _lfail,
    last_error_code = _lcode, last_latency_ms = _llat, open_incident = _open
  WHERE service = _service;

  IF _event IS NOT NULL AND _notify THEN
    PERFORM public.ops_notify_admins('ops:incident:' || _inc::text || ':' || _event, _inc::text,
      CASE WHEN _event = 'start' THEN _label || ' outage started' ELSE _label || ' recovered' END);
  END IF;
  RETURN jsonb_build_object('status', _cur, 'event', _event, 'incident', _inc);
END $function$
;

CREATE OR REPLACE FUNCTION public.ops_health_summary(_days integer DEFAULT 7)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  _admin boolean := public.ops_require();
  _d integer := least(greatest(coalesce(_days, 7), 1), 30);
  _f timestamptz := now() - make_interval(days => _d);
  _out jsonb;
BEGIN
  SELECT jsonb_build_object(
    'days', _d,
    'isAdmin', _admin,
    'services', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'key', s.key, 'label', s.label, 'mode', s.mode, 'enabled', s.enabled,
        'status', CASE WHEN NOT s.enabled THEN 'unknown'
          WHEN t.last_checked_at IS NULL OR t.last_checked_at < now() - make_interval(secs => s.interval_seconds * 3)
            THEN 'unknown' ELSE t.status END,
        'stale', t.last_checked_at IS NULL OR t.last_checked_at < now() - make_interval(secs => s.interval_seconds * 3),
        'lastCheckedAt', t.last_checked_at, 'lastSuccessAt', t.last_success_at,
        'lastFailureAt', t.last_failure_at, 'lastErrorCode', t.last_error_code,
        'latencyMs', t.last_latency_ms, 'failureCount', coalesce(t.failure_count, 0),
        'openIncident', t.open_incident,
        'availability', (SELECT round(100.0 * count(*) FILTER (WHERE c.status IN ('operational','degraded'))
            / nullif(count(*) FILTER (WHERE c.status <> 'unknown'), 0), 2)
          FROM public.ops_health_checks c WHERE c.service = s.key AND c.checked_at >= _f),
        'checks', (SELECT count(*) FROM public.ops_health_checks c WHERE c.service = s.key AND c.checked_at >= _f),
        'daily', coalesce((SELECT jsonb_agg(jsonb_build_object('day', x.dy, 'uptime', x.up, 'avgMs', x.ms, 'checks', x.cnt) ORDER BY x.dy)
          FROM (SELECT (c.checked_at AT TIME ZONE 'utc')::date AS dy,
              round(100.0 * count(*) FILTER (WHERE c.status IN ('operational','degraded'))
                / nullif(count(*) FILTER (WHERE c.status <> 'unknown'), 0), 2) AS up,
              round(avg(c.latency_ms))::int AS ms, count(*) AS cnt
            FROM public.ops_health_checks c WHERE c.service = s.key AND c.checked_at >= _f GROUP BY 1) x), '[]'::jsonb),
        'config', CASE WHEN _admin THEN jsonb_build_object('intervalSeconds', s.interval_seconds,
          'timeoutMs', s.timeout_ms, 'degradedMs', s.degraded_ms, 'failThreshold', s.fail_threshold,
          'recoverThreshold', s.recover_threshold, 'notify', s.notify) END
      ) ORDER BY s.key) FROM public.ops_services s LEFT JOIN public.ops_service_state t ON t.service = s.key), '[]'::jsonb),
    'incidents', coalesce((SELECT jsonb_agg(jsonb_build_object('id', i.id, 'service', i.service,
        'startedAt', i.started_at, 'endedAt', i.ended_at, 'worstStatus', i.worst_status,
        'errorCode', i.last_error_code, 'failedChecks', i.failed_checks,
        'durationSeconds', extract(epoch FROM coalesce(i.ended_at, now()) - i.started_at)::bigint)
        ORDER BY i.started_at DESC) FROM (SELECT * FROM public.ops_incidents oi
          WHERE coalesce(oi.ended_at, now()) >= _f ORDER BY oi.started_at DESC LIMIT 50) i), '[]'::jsonb),
    'failures', coalesce((SELECT jsonb_agg(jsonb_build_object('service', c.service, 'checkedAt', c.checked_at,
        'status', c.status, 'errorCode', c.error_code, 'latencyMs', c.latency_ms) ORDER BY c.checked_at DESC)
        FROM (SELECT * FROM public.ops_health_checks hc WHERE hc.checked_at >= _f AND hc.status IN ('degraded','down')
          ORDER BY hc.checked_at DESC LIMIT 50) c), '[]'::jsonb)
  ) INTO _out;
  RETURN _out;
END $function$
;

CREATE OR REPLACE FUNCTION public.ops_history_lock()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('app.ops_prune', true) = 'on' THEN RETURN OLD; END IF;
  IF TG_OP = 'UPDATE' AND TG_TABLE_NAME = 'ops_incidents'
     AND current_setting('app.ops_write', true) = 'on' THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'monitoring history is append-only' USING ERRCODE = '42501';
END $function$
;

CREATE OR REPLACE FUNCTION public.ops_monitoring_prune(_dry_run boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  _cutoff timestamptz := now() - interval '30 days';
  _checks bigint; _incidents bigint; _errors bigint; _daily bigint;
BEGIN
  SELECT count(*) INTO _checks FROM public.ops_health_checks WHERE checked_at < _cutoff;
  SELECT count(*) INTO _incidents FROM public.ops_incidents WHERE ended_at IS NOT NULL AND ended_at < _cutoff;
  SELECT count(*) INTO _errors FROM public.ops_error_groups WHERE last_seen < _cutoff;
  SELECT count(*) INTO _daily FROM public.ops_error_daily WHERE day < (_cutoff AT TIME ZONE 'utc')::date;
  IF coalesce(_dry_run, true) THEN
    RETURN jsonb_build_object('dryRun', true, 'cutoff', _cutoff, 'checks', _checks,
      'incidents', _incidents, 'errorGroups', _errors, 'dailyRows', _daily);
  END IF;
  PERFORM set_config('app.ops_prune', 'on', true);
  DELETE FROM public.ops_health_checks WHERE checked_at < _cutoff;
  DELETE FROM public.ops_incidents i WHERE i.ended_at IS NOT NULL AND i.ended_at < _cutoff
    AND NOT EXISTS (SELECT 1 FROM public.ops_service_state s WHERE s.open_incident = i.id);
  DELETE FROM public.ops_error_daily WHERE day < (_cutoff AT TIME ZONE 'utc')::date;
  DELETE FROM public.ops_error_groups WHERE last_seen < _cutoff;
  PERFORM set_config('app.ops_prune', 'off', true);
  RETURN jsonb_build_object('dryRun', false, 'cutoff', _cutoff, 'checks', _checks,
    'incidents', _incidents, 'errorGroups', _errors, 'dailyRows', _daily);
END $function$
;

CREATE OR REPLACE FUNCTION public.ops_monitoring_prune_preview()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  PERFORM public.ops_require_admin();
  RETURN public.ops_monitoring_prune(true);
END $function$
;

CREATE OR REPLACE FUNCTION public.ops_notify_admins(_key text, _item text, _text text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF NOT public.feature_enabled('ops_monitoring') THEN RETURN; END IF;
  PERFORM public.notify_users(ARRAY(SELECT DISTINCT r.user_id FROM public.user_roles r
    WHERE r.role = 'admin' AND public.is_active_admin(r.user_id)), _key, 'ops_alert', _item, _text, '');
END $function$
;

CREATE OR REPLACE FUNCTION public.ops_require()
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  PERFORM public.feature_require('ops_monitoring', auth.uid());
  IF NOT public.security_is_viewer(auth.uid()) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  RETURN public.is_active_admin(auth.uid());
END $function$
;

CREATE OR REPLACE FUNCTION public.ops_require_admin()
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF NOT public.ops_require() THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
END $function$
;

CREATE OR REPLACE FUNCTION public.ops_service_config_set(_service text, _interval integer, _timeout integer, _degraded integer, _fail integer, _recover integer, _notify boolean, _enabled boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _old record;
BEGIN
  PERFORM public.ops_require_admin();
  SELECT s.interval_seconds, s.timeout_ms, s.degraded_ms, s.fail_threshold, s.recover_threshold,
      s.notify, s.enabled INTO _old
    FROM public.ops_services s WHERE s.key = _service FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'unknown_service' USING ERRCODE = '22023'; END IF;
  UPDATE public.ops_services SET interval_seconds = _interval, timeout_ms = _timeout,
    degraded_ms = _degraded, fail_threshold = _fail, recover_threshold = _recover,
    notify = _notify, enabled = _enabled, updated_at = now(), updated_by = auth.uid()
  WHERE key = _service;
  INSERT INTO public.admin_activity(user_id, email, action, target, details, source, outcome)
  VALUES (auth.uid(), (SELECT email FROM auth.users WHERE id = auth.uid()),
    'monitoring.service_config', _service,
    format('interval %s->%s, timeout %s->%s, degraded %s->%s, fail %s->%s, recover %s->%s, notify %s->%s, enabled %s->%s',
      _old.interval_seconds, _interval, _old.timeout_ms, _timeout, _old.degraded_ms, _degraded,
      _old.fail_threshold, _fail, _old.recover_threshold, _recover, _old.notify, _notify, _old.enabled, _enabled),
    'database', 'success');
END $function$
;

CREATE OR REPLACE FUNCTION public.ops_services_due(_force boolean DEFAULT false)
 RETURNS TABLE(key text, mode text, timeout_ms integer, degraded_ms integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT s.key, s.mode, s.timeout_ms, s.degraded_ms FROM public.ops_services s
  LEFT JOIN public.ops_service_state t ON t.service = s.key
  WHERE s.enabled AND (t.last_checked_at IS NULL
    OR t.last_checked_at <= now() - make_interval(secs => CASE WHEN _force THEN 60 ELSE s.interval_seconds - 15 END))
  ORDER BY s.key
$function$
;

CREATE OR REPLACE FUNCTION public.perm_can_quadrant(_uid uuid, _q text, _edit boolean)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE d record; g_edit boolean; g_view boolean;
BEGIN
  IF _uid IS NULL OR (auth.uid() IS NOT NULL AND _uid <> auth.uid() AND NOT public.is_active_admin(auth.uid())) THEN RETURN false; END IF;
  IF public.is_active_admin(_uid) THEN RETURN true; END IF;
  SELECT can_view, can_edit INTO d FROM public.perm_user_quadrants
   WHERE user_id=_uid AND quadrant_id=_q AND public.perm_live(expires_at);
  IF FOUND THEN RETURN CASE WHEN _edit THEN d.can_edit ELSE (d.can_view OR d.can_edit) END; END IF;
  SELECT bool_or(gq.can_edit), bool_or(gq.can_view OR gq.can_edit) INTO g_edit, g_view
    FROM public.perm_group_quadrants gq JOIN public.perm_group_members m ON m.group_id=gq.group_id
   WHERE m.user_id=_uid AND gq.quadrant_id=_q;
  IF g_view IS NOT NULL THEN RETURN CASE WHEN _edit THEN g_edit ELSE g_view END; END IF;
  IF EXISTS (SELECT 1 FROM public.perm_user_quadrants WHERE user_id=_uid AND public.perm_live(expires_at))
     OR EXISTS (SELECT 1 FROM public.perm_group_quadrants gq JOIN public.perm_group_members m ON m.group_id=gq.group_id WHERE m.user_id=_uid AND gq.can_edit) THEN
    RETURN NOT _edit;
  END IF;
  IF NOT _edit THEN RETURN true; END IF;
  RETURN public.has_role(_uid,'editor') AND (
    NOT EXISTS (SELECT 1 FROM public.editor_quadrants WHERE user_id=_uid)
    OR EXISTS (SELECT 1 FROM public.editor_quadrants WHERE user_id=_uid AND quadrant=_q));
END $function$
;

CREATE OR REPLACE FUNCTION public.perm_can_service(_uid uuid, _svc text, _need text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT public.perm_level_rank(public.perm_service_level(_uid,_svc)) >= public.perm_level_rank(_need) $function$
;

CREATE OR REPLACE FUNCTION public.perm_can_technology(_uid uuid, _item text, _edit boolean)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE d record; q text;
BEGIN
  IF _uid IS NULL OR (auth.uid() IS NOT NULL AND _uid <> auth.uid() AND NOT public.is_active_admin(auth.uid())) THEN RETURN false; END IF;
  IF public.is_active_admin(_uid) THEN RETURN true; END IF;
  SELECT can_view, can_edit INTO d FROM public.perm_user_technologies
   WHERE user_id=_uid AND item_id=_item AND public.perm_live(expires_at);
  IF FOUND THEN RETURN CASE WHEN _edit THEN d.can_edit ELSE (d.can_view OR d.can_edit) END; END IF;
  SELECT bool_or(gt.can_edit), bool_or(gt.can_view OR gt.can_edit) INTO d
    FROM public.perm_group_technologies gt JOIN public.perm_group_members m ON m.group_id=gt.group_id
   WHERE m.user_id=_uid AND gt.item_id=_item AND public.perm_live(gt.expires_at);
  IF d.bool_or IS NOT NULL AND (CASE WHEN _edit THEN d.bool_or ELSE true END) THEN RETURN true; END IF;
  SELECT data->>'quadrant' INTO q FROM public.radar_items WHERE id=_item;
  RETURN public.perm_can_quadrant(_uid, q, _edit);
END $function$
;

CREATE OR REPLACE FUNCTION public.perm_categories_sync_trigger()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF NEW.key = 'categories' THEN PERFORM public.perm_sync_quadrant_groups_core(); END IF;
  RETURN NEW;
END $function$
;

CREATE OR REPLACE FUNCTION public.perm_group_delete(_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE g record; n int;
BEGIN
  PERFORM public.perm_require_admin();
  SELECT * INTO g FROM public.perm_groups WHERE id=_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
  IF g.auto_created THEN RAISE EXCEPTION 'quadrant_group_protected'; END IF;
  SELECT count(*) INTO n FROM public.perm_group_members WHERE group_id=_id;
  DELETE FROM public.perm_service_grants WHERE subject_type='group' AND subject_id=_id;
  DELETE FROM public.perm_groups WHERE id=_id;
  INSERT INTO public.perm_audit(actor, action, subject_type, subject_id, target, details)
    VALUES (auth.uid(), 'group_delete', 'group', _id, g.name, jsonb_build_object('members', n));
END $function$
;

CREATE OR REPLACE FUNCTION public.perm_group_save(_id uuid, _name text, _description text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE gid uuid; old record;
BEGIN
  PERFORM public.perm_require_admin();
  _name := btrim(COALESCE(_name,''));
  IF length(_name) NOT BETWEEN 1 AND 80 THEN RAISE EXCEPTION 'invalid_name'; END IF;
  _description := NULLIF(left(btrim(COALESCE(_description,'')), 500), '');
  IF EXISTS (SELECT 1 FROM public.perm_groups WHERE lower(name)=lower(_name) AND id IS DISTINCT FROM _id) THEN
    RAISE EXCEPTION 'duplicate_name';
  END IF;
  IF _id IS NULL THEN
    INSERT INTO public.perm_groups(name, description, created_by) VALUES (_name, _description, auth.uid()) RETURNING id INTO gid;
    INSERT INTO public.perm_audit(actor, action, subject_type, subject_id, target, details)
      VALUES (auth.uid(), 'group_create', 'group', gid, _name, jsonb_build_object('description', _description));
  ELSE
    SELECT * INTO old FROM public.perm_groups WHERE id=_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
    UPDATE public.perm_groups SET name=_name, description=_description,
      renamed_manually = renamed_manually OR (auto_created AND name <> _name)
     WHERE id=_id;
    gid := _id;
    INSERT INTO public.perm_audit(actor, action, subject_type, subject_id, target, details)
      VALUES (auth.uid(), 'group_update', 'group', gid, _name,
              jsonb_build_object('before', jsonb_build_object('name', old.name, 'description', old.description),
                                 'after', jsonb_build_object('name', _name, 'description', _description)));
  END IF;
  RETURN gid;
END $function$
;

CREATE OR REPLACE FUNCTION public.perm_group_set_members(_group uuid, _users uuid[])
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE before uuid[]; n int;
BEGIN
  PERFORM public.perm_require_admin();
  IF NOT EXISTS (SELECT 1 FROM public.perm_groups WHERE id=_group) THEN RAISE EXCEPTION 'not_found'; END IF;
  _users := COALESCE(_users, '{}');
  IF EXISTS (SELECT 1 FROM unnest(_users) u WHERE NOT EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id=u)) THEN
    RAISE EXCEPTION 'invalid_user';
  END IF;
  SELECT COALESCE(array_agg(user_id ORDER BY user_id), '{}') INTO before FROM public.perm_group_members WHERE group_id=_group;
  DELETE FROM public.perm_group_members WHERE group_id=_group AND NOT (user_id = ANY(_users));
  INSERT INTO public.perm_group_members(group_id, user_id, added_by)
    SELECT _group, u, auth.uid() FROM (SELECT DISTINCT unnest(_users) u) s ON CONFLICT DO NOTHING;
  SELECT count(*) INTO n FROM public.perm_group_members WHERE group_id=_group;
  INSERT INTO public.perm_audit(actor, action, subject_type, subject_id, target, details)
    VALUES (auth.uid(), 'set_group_members', 'group', _group, 'members',
            jsonb_build_object('before', to_jsonb(before), 'after', to_jsonb(_users)));
  RETURN n;
END $function$
;

CREATE OR REPLACE FUNCTION public.perm_level_rank(_l text)
 RETURNS integer
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT CASE _l WHEN 'admin' THEN 3 WHEN 'write' THEN 2 WHEN 'read' THEN 1 ELSE 0 END $function$
;

CREATE OR REPLACE FUNCTION public.perm_live(_exp timestamp with time zone)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$ SELECT _exp IS NULL OR _exp > now() $function$
;

CREATE OR REPLACE FUNCTION public.perm_my_denied_services()
 RETURNS SETOF text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT s.key FROM public.perm_services s WHERE public.perm_service_denied(auth.uid(), s.key) ORDER BY s.sort $function$
;

CREATE OR REPLACE FUNCTION public.perm_my_locked_technologies()
 RETURNS SETOF text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT DISTINCT t.item_id FROM (
    SELECT item_id FROM public.perm_user_technologies WHERE user_id=auth.uid()
    UNION SELECT gt.item_id FROM public.perm_group_technologies gt JOIN public.perm_group_members m ON m.group_id=gt.group_id WHERE m.user_id=auth.uid()
  ) t WHERE public.perm_technology_locked(auth.uid(), t.item_id) $function$
;

CREATE OR REPLACE FUNCTION public.perm_my_services()
 RETURNS TABLE(service_key text, level text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT s.key, public.perm_service_level(auth.uid(), s.key) FROM public.perm_services s WHERE auth.uid() IS NOT NULL ORDER BY s.sort $function$
;

CREATE OR REPLACE FUNCTION public.perm_radar_items_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE uid uuid := auth.uid();
BEGIN
  IF uid IS NULL THEN RETURN coalesce(NEW, OLD); END IF;
  IF public.perm_service_denied(uid, 'technologies.edit') THEN
    RAISE EXCEPTION 'permission_denied:technologies.edit' USING ERRCODE = '42501';
  END IF;
  IF TG_OP <> 'INSERT' AND public.perm_technology_locked(uid, OLD.id) THEN
    RAISE EXCEPTION 'permission_denied:technology' USING ERRCODE = '42501';
  END IF;
  RETURN coalesce(NEW, OLD);
END $function$
;

CREATE OR REPLACE FUNCTION public.perm_requests_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF public.perm_service_denied(auth.uid(), 'requests.submit') THEN
    RAISE EXCEPTION 'permission_denied:requests.submit' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $function$
;

CREATE OR REPLACE FUNCTION public.perm_require_admin()
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
END $function$
;

CREATE OR REPLACE FUNCTION public.perm_require_service(_svc text)
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF public.perm_service_denied(auth.uid(), _svc) THEN
    RAISE EXCEPTION 'permission_denied:%', _svc USING ERRCODE = '42501';
  END IF;
END $function$
;

CREATE OR REPLACE FUNCTION public.perm_service_denied(_uid uuid, _svc text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT _uid IS NOT NULL AND NOT public.is_active_admin(_uid)
    AND EXISTS (SELECT 1 FROM public.perm_service_grants g
       WHERE g.service_key = _svc AND public.perm_live(g.expires_at)
         AND ((g.subject_type='user' AND g.subject_id=_uid)
           OR (g.subject_type='group' AND g.subject_id IN (SELECT group_id FROM public.perm_group_members WHERE user_id=_uid))))
    AND public.perm_service_level(_uid, _svc) = 'none' $function$
;

CREATE OR REPLACE FUNCTION public.perm_service_level(_uid uuid, _svc text)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE lvls text[]; sec text;
BEGIN
  IF _uid IS NULL OR (auth.uid() IS NOT NULL AND _uid <> auth.uid() AND NOT public.is_active_admin(auth.uid())) THEN RETURN 'none'; END IF;
  IF public.is_active_admin(_uid) THEN RETURN 'admin'; END IF;
  SELECT array_agg(g.level) INTO lvls FROM public.perm_service_grants g
   WHERE g.service_key = _svc AND public.perm_live(g.expires_at)
     AND ((g.subject_type='user' AND g.subject_id=_uid)
       OR (g.subject_type='group' AND g.subject_id IN (SELECT group_id FROM public.perm_group_members WHERE user_id=_uid)));
  IF lvls IS NOT NULL THEN
    IF 'none' = ANY(lvls) THEN RETURN 'none'; END IF;
    RETURN (SELECT l FROM unnest(lvls) l ORDER BY public.perm_level_rank(l) DESC LIMIT 1);
  END IF;
  SELECT section INTO sec FROM public.perm_services WHERE key=_svc;
  IF public.has_role(_uid,'editor') THEN RETURN CASE WHEN sec='content' THEN 'write' ELSE 'read' END; END IF;
  IF EXISTS (SELECT 1 FROM public.user_roles WHERE user_id=_uid) THEN RETURN CASE WHEN sec='content' THEN 'read' ELSE 'none' END; END IF;
  RETURN 'none';
END $function$
;

CREATE OR REPLACE FUNCTION public.perm_set_quadrant_grant(_subject_type text, _subject uuid, _quadrant text, _level text, _expires timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v boolean; e boolean;
BEGIN
  PERFORM public.perm_require_admin();
  IF _level NOT IN ('inherit','none','view','edit') THEN RAISE EXCEPTION 'invalid_level'; END IF;
  IF COALESCE(btrim(_quadrant),'') = '' OR NOT EXISTS (
     SELECT 1 FROM jsonb_array_elements(COALESCE((SELECT value FROM public.radar_config WHERE key='categories'),'[]'::jsonb)) c
      WHERE c->>'id' = _quadrant) THEN RAISE EXCEPTION 'invalid_quadrant'; END IF;
  IF _expires IS NOT NULL AND _expires <= now() THEN RAISE EXCEPTION 'invalid_expiry'; END IF;
  v := _level IN ('view','edit'); e := _level = 'edit';
  IF _subject_type = 'group' THEN
    IF NOT EXISTS (SELECT 1 FROM public.perm_groups WHERE id=_subject) THEN RAISE EXCEPTION 'not_found'; END IF;
    IF _level = 'inherit' THEN DELETE FROM public.perm_group_quadrants WHERE group_id=_subject AND quadrant_id=_quadrant;
    ELSE INSERT INTO public.perm_group_quadrants(group_id, quadrant_id, can_view, can_edit) VALUES (_subject,_quadrant,v,e)
      ON CONFLICT (group_id, quadrant_id) DO UPDATE SET can_view=v, can_edit=e; END IF;
  ELSIF _subject_type = 'user' THEN
    IF NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id=_subject) THEN RAISE EXCEPTION 'not_found'; END IF;
    IF _level = 'inherit' THEN DELETE FROM public.perm_user_quadrants WHERE user_id=_subject AND quadrant_id=_quadrant;
    ELSE INSERT INTO public.perm_user_quadrants(user_id, quadrant_id, can_view, can_edit, expires_at) VALUES (_subject,_quadrant,v,e,_expires)
      ON CONFLICT (user_id, quadrant_id) DO UPDATE SET can_view=v, can_edit=e, expires_at=_expires; END IF;
  ELSE RAISE EXCEPTION 'invalid_subject'; END IF;
  INSERT INTO public.perm_audit(actor, action, subject_type, subject_id, target, details)
    VALUES (auth.uid(), 'set_quadrant_grant', _subject_type, _subject, _quadrant, jsonb_build_object('level', _level, 'expires_at', _expires));
END $function$
;

CREATE OR REPLACE FUNCTION public.perm_set_service_grant(_subject_type text, _subject uuid, _service text, _level text, _expires timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  PERFORM public.perm_require_admin();
  IF _level NOT IN ('inherit','none','read','write','admin') THEN RAISE EXCEPTION 'invalid_level'; END IF;
  IF _subject_type NOT IN ('user','group') THEN RAISE EXCEPTION 'invalid_subject'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.perm_services WHERE key=_service) THEN RAISE EXCEPTION 'invalid_service'; END IF;
  IF _expires IS NOT NULL AND _expires <= now() THEN RAISE EXCEPTION 'invalid_expiry'; END IF;
  IF _subject_type='group' AND NOT EXISTS (SELECT 1 FROM public.perm_groups WHERE id=_subject) THEN RAISE EXCEPTION 'not_found'; END IF;
  IF _subject_type='user' AND NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id=_subject) THEN RAISE EXCEPTION 'not_found'; END IF;
  IF _level = 'inherit' THEN
    DELETE FROM public.perm_service_grants WHERE subject_type=_subject_type AND subject_id=_subject AND service_key=_service;
  ELSE
    INSERT INTO public.perm_service_grants(subject_type, subject_id, service_key, level, expires_at)
      VALUES (_subject_type,_subject,_service,_level,_expires)
      ON CONFLICT (subject_type, subject_id, service_key) DO UPDATE SET level=_level, expires_at=_expires;
  END IF;
  INSERT INTO public.perm_audit(actor, action, subject_type, subject_id, target, details)
    VALUES (auth.uid(), 'set_service_grant', _subject_type, _subject, _service, jsonb_build_object('level', _level, 'expires_at', _expires));
END $function$
;

CREATE OR REPLACE FUNCTION public.perm_set_technology_grant(_subject_type text, _subject uuid, _item text, _level text, _expires timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v boolean; e boolean;
BEGIN
  PERFORM public.perm_require_admin();
  IF _level NOT IN ('inherit','none','view','edit') THEN RAISE EXCEPTION 'invalid_level'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.radar_items WHERE id=_item) THEN RAISE EXCEPTION 'invalid_technology'; END IF;
  IF _expires IS NOT NULL AND _expires <= now() THEN RAISE EXCEPTION 'invalid_expiry'; END IF;
  v := _level IN ('view','edit'); e := _level = 'edit';
  IF _subject_type = 'group' THEN
    IF NOT EXISTS (SELECT 1 FROM public.perm_groups WHERE id=_subject) THEN RAISE EXCEPTION 'not_found'; END IF;
    IF _level = 'inherit' THEN DELETE FROM public.perm_group_technologies WHERE group_id=_subject AND item_id=_item;
    ELSE INSERT INTO public.perm_group_technologies(group_id, item_id, can_view, can_edit, expires_at) VALUES (_subject,_item,v,e,_expires)
      ON CONFLICT (group_id, item_id) DO UPDATE SET can_view=v, can_edit=e, expires_at=_expires; END IF;
  ELSIF _subject_type = 'user' THEN
    IF NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id=_subject) THEN RAISE EXCEPTION 'not_found'; END IF;
    IF _level = 'inherit' THEN DELETE FROM public.perm_user_technologies WHERE user_id=_subject AND item_id=_item;
    ELSE INSERT INTO public.perm_user_technologies(user_id, item_id, can_view, can_edit, expires_at) VALUES (_subject,_item,v,e,_expires)
      ON CONFLICT (user_id, item_id) DO UPDATE SET can_view=v, can_edit=e, expires_at=_expires; END IF;
  ELSE RAISE EXCEPTION 'invalid_subject'; END IF;
  INSERT INTO public.perm_audit(actor, action, subject_type, subject_id, target, details)
    VALUES (auth.uid(), 'set_technology_grant', _subject_type, _subject, _item, jsonb_build_object('level', _level, 'expires_at', _expires));
END $function$
;

CREATE OR REPLACE FUNCTION public.perm_set_user_groups(_user uuid, _groups uuid[])
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE before uuid[]; n integer;
BEGIN
  IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id=_user) THEN RAISE EXCEPTION 'not_found'; END IF;
  _groups := COALESCE(_groups, '{}');
  IF EXISTS (SELECT 1 FROM unnest(_groups) g WHERE NOT EXISTS (SELECT 1 FROM public.perm_groups p WHERE p.id=g)) THEN
    RAISE EXCEPTION 'invalid_group';
  END IF;
  SELECT COALESCE(array_agg(group_id ORDER BY group_id), '{}') INTO before FROM public.perm_group_members WHERE user_id=_user;
  DELETE FROM public.perm_group_members WHERE user_id=_user AND NOT (group_id = ANY(_groups));
  INSERT INTO public.perm_group_members(group_id, user_id, added_by)
    SELECT DISTINCT g, _user, auth.uid() FROM unnest(_groups) g ON CONFLICT DO NOTHING;
  SELECT count(*) INTO n FROM public.perm_group_members WHERE user_id=_user;
  INSERT INTO public.perm_audit(actor, action, subject_type, subject_id, target, details)
    VALUES (auth.uid(), 'set_user_groups', 'user', _user, 'groups',
            jsonb_build_object('before', to_jsonb(before), 'after', to_jsonb(_groups)));
  RETURN n;
END $function$
;

CREATE OR REPLACE FUNCTION public.perm_sync_quadrant_groups()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE n integer;
BEGIN
  IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
  n := public.perm_sync_quadrant_groups_core();
  INSERT INTO public.perm_audit(actor, action, target, details) VALUES (auth.uid(), 'sync_groups', 'quadrants', jsonb_build_object('created', n));
  RETURN n;
END $function$
;

CREATE OR REPLACE FUNCTION public.perm_sync_quadrant_groups_core()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE n integer := 0; cat jsonb; qname text;
BEGIN
  FOR cat IN SELECT jsonb_array_elements(COALESCE((SELECT value FROM public.radar_config WHERE key='categories'),'[]'::jsonb)) LOOP
    CONTINUE WHEN COALESCE(cat->>'id','') = '';
    qname := left(COALESCE(NULLIF(btrim(cat->>'name'),''), cat->>'id'), 80);
    IF EXISTS (SELECT 1 FROM public.perm_groups WHERE quadrant_id = cat->>'id' AND auto_created) THEN
      UPDATE public.perm_groups SET name = qname
       WHERE quadrant_id = cat->>'id' AND auto_created AND NOT renamed_manually AND name <> qname
         AND NOT EXISTS (SELECT 1 FROM public.perm_groups g2 WHERE g2.name = qname);
    ELSIF NOT EXISTS (SELECT 1 FROM public.perm_groups WHERE name = qname) THEN
      INSERT INTO public.perm_groups(name, quadrant_id, is_quadrant_group, auto_created)
        VALUES (qname, cat->>'id', true, true);
      n := n + 1;
    END IF;
  END LOOP;
  -- Quadrant removed: drop its auto group (grants cascade); manual groups are kept.
  DELETE FROM public.perm_groups g WHERE g.auto_created AND NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(COALESCE((SELECT value FROM public.radar_config WHERE key='categories'),'[]'::jsonb)) c
    WHERE c->>'id' = g.quadrant_id);
  RETURN n;
END $function$
;

CREATE OR REPLACE FUNCTION public.perm_technology_locked(_uid uuid, _item text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE d record; g boolean;
BEGIN
  IF _uid IS NULL OR public.is_active_admin(_uid) THEN RETURN false; END IF;
  SELECT can_edit INTO d FROM public.perm_user_technologies WHERE user_id=_uid AND item_id=_item AND public.perm_live(expires_at);
  IF FOUND THEN RETURN NOT d.can_edit; END IF;
  SELECT bool_or(gt.can_edit) INTO g FROM public.perm_group_technologies gt
    JOIN public.perm_group_members m ON m.group_id=gt.group_id
   WHERE m.user_id=_uid AND gt.item_id=_item AND public.perm_live(gt.expires_at);
  RETURN g IS NOT NULL AND NOT g;
END $function$
;

CREATE OR REPLACE FUNCTION public.r11_may_inspect(_target uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE c jsonb := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
BEGIN
  -- Service role, cron and direct database sessions are not end-user probes.
  IF c IS NULL OR coalesce(c->>'role', '') NOT IN ('authenticated', 'anon') THEN RETURN true; END IF;
  -- Triggers run fixed internal logic (e.g. notifying reviewers), never caller-chosen ids.
  IF pg_trigger_depth() > 0 THEN RETURN true; END IF;
  IF auth.uid() IS NOT NULL AND _target IS NOT DISTINCT FROM auth.uid() THEN RETURN true; END IF;
  RETURN auth.uid() IS NOT NULL AND public.is_active_admin(auth.uid());
END $function$
;

CREATE OR REPLACE FUNCTION public.radar_change_events_immutable()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN RAISE EXCEPTION 'radar_change_events is append-only'; END $function$
;

CREATE OR REPLACE FUNCTION public.radar_config_public()
 RETURNS TABLE(key text, value jsonb, updated_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT c.key,
    CASE WHEN c.key = 'settings' AND jsonb_typeof(c.value) = 'object' THEN
      jsonb_strip_nulls(jsonb_build_object(
        'title', c.value->'title', 'titleAr', c.value->'titleAr',
        'logo', CASE WHEN public.radar_logo_valid(c.value->'logo') THEN c.value->'logo' END,
        'arabicEnabled', CASE WHEN jsonb_typeof(c.value->'arabicEnabled') = 'boolean' THEN c.value->'arabicEnabled' END,
        'designTheme', CASE WHEN c.value->>'designTheme' IN ('classic','quantum','circuit','holo','neural','orbit','strata','warp','mission','galactic','city','tobe','chronos','mosaic','reactor','fabric','doppler') THEN c.value->'designTheme' END,
        'loginStyle', CASE WHEN c.value->>'loginStyle' IN ('radar','split','glass','minimal','blueprint','orbit') THEN c.value->'loginStyle' END,
        'siteMode', CASE WHEN c.value->>'siteMode' IN ('auto','light','dark') THEN c.value->'siteMode' END,
        'size', c.value->'size', 'colorTheme', c.value->'colorTheme', 'fontTheme', c.value->'fontTheme',
        'footerFirst', c.value->'footerFirst', 'footerSecond', c.value->'footerSecond',
        'footerPrefix', CASE WHEN jsonb_typeof(c.value->'footerPrefix') = 'string'
                         AND char_length(c.value->>'footerPrefix') <= 80 THEN c.value->'footerPrefix' END,
        'footerFirstUrl', CASE WHEN jsonb_typeof(c.value->'footerFirstUrl') = 'string'
                         AND (c.value->>'footerFirstUrl' = '' OR c.value->>'footerFirstUrl' ~ '^https://[^\s"<>]+$' AND char_length(c.value->>'footerFirstUrl') BETWEEN 11 AND 300)
                         THEN c.value->'footerFirstUrl' END,
        'footerSecondUrl', CASE WHEN jsonb_typeof(c.value->'footerSecondUrl') = 'string'
                         AND (c.value->>'footerSecondUrl' = '' OR c.value->>'footerSecondUrl' ~ '^https://[^\s"<>]+$' AND char_length(c.value->>'footerSecondUrl') BETWEEN 11 AND 300)
                         THEN c.value->'footerSecondUrl' END,
        'about', CASE WHEN jsonb_typeof(c.value->'about') = 'object' THEN
          jsonb_strip_nulls(jsonb_build_object(
            'version', CASE WHEN jsonb_typeof(c.value->'about'->'version') = 'string'
              AND char_length(c.value->'about'->>'version') <= 40 THEN c.value->'about'->'version' END,
            'developers', CASE WHEN jsonb_typeof(c.value->'about'->'developers') = 'string'
              AND char_length(c.value->'about'->>'developers') <= 500 THEN c.value->'about'->'developers' END,
            'updates', CASE WHEN jsonb_typeof(c.value->'about'->'updates') = 'string'
              AND char_length(c.value->'about'->>'updates') <= 3000 THEN c.value->'about'->'updates' END)) END,
        'navMenu', c.value->'navMenu', 'guestEntryEnabled', c.value->'guestEntryEnabled',
        'ssoEnabled', to_jsonb(coalesce((c.value->>'ssoEnabled')::boolean, false)
                       AND coalesce(c.value->>'ssoDomain', '') <> ''),
        'ssoEnforced', to_jsonb(coalesce((c.value->>'ssoEnforced')::boolean, false)
                       AND coalesce((c.value->>'ssoEnabled')::boolean, false)
                       AND coalesce(c.value->>'ssoDomain', '') <> ''),
        'radarStyle', CASE WHEN c.value->>'radarStyle' IN ('pulse','neon','glass','constellation','blueprint')
                       THEN to_jsonb(c.value->>'radarStyle') END,
        'detailStyle', CASE WHEN c.value->>'detailStyle' IN ('classic','drawer','mission','glass','bento','brief','dossier','board')
                       THEN to_jsonb(c.value->>'detailStyle') END,
        'techPageLayout', CASE WHEN c.value->>'techPageLayout' IN ('classic','brief','dossier','board')
                       THEN to_jsonb(c.value->>'techPageLayout') END,
        'govcomLayout', CASE WHEN c.value->>'govcomLayout' IN ('classic','mission','boardroom')
                       THEN to_jsonb(c.value->>'govcomLayout') END,
        'radarIndicators', CASE WHEN jsonb_typeof(c.value->'radarIndicators') = 'object' THEN
          jsonb_strip_nulls(jsonb_build_object(
            'change', CASE WHEN jsonb_typeof(c.value->'radarIndicators'->'change') = 'boolean' THEN c.value->'radarIndicators'->'change' END,
            'review', CASE WHEN jsonb_typeof(c.value->'radarIndicators'->'review') = 'boolean' THEN c.value->'radarIndicators'->'review' END,
            'security', CASE WHEN jsonb_typeof(c.value->'radarIndicators'->'security') = 'boolean' THEN c.value->'radarIndicators'->'security' END,
            'licence', CASE WHEN jsonb_typeof(c.value->'radarIndicators'->'licence') = 'boolean' THEN c.value->'radarIndicators'->'licence' END))
          END))
    ELSE c.value END,
    c.updated_at
  FROM public.radar_config c
  WHERE c.key IN ('categories', 'settings')
  UNION ALL
  SELECT c.key, c.value->'published', c.updated_at FROM public.radar_config c
  WHERE c.key='homeLayout' AND public.home_layout_valid(c.value->'published');
$function$
;

CREATE OR REPLACE FUNCTION public.radar_config_validate_logo()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF NEW.key = 'settings' AND jsonb_typeof(NEW.value) = 'object'
     AND NOT public.radar_logo_valid(NEW.value->'logo') THEN
    RAISE EXCEPTION 'invalid_logo' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END $function$
;

CREATE OR REPLACE FUNCTION public.radar_create_draft(_title text, _release_date date, _changelog text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _id uuid; _n int; _cats jsonb; _settings jsonb;
BEGIN
 PERFORM public.feature_require_operation('editions');
  IF NOT public.has_role(auth.uid(), 'admin') OR NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF _title IS NULL OR char_length(btrim(_title)) < 3 THEN RAISE EXCEPTION 'title_required' USING ERRCODE = '22023'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('radar_items_replace'));
  SELECT value INTO _cats FROM public.radar_config WHERE key = 'categories';
  SELECT jsonb_object_agg(k, value->k) INTO _settings
    FROM public.radar_config CROSS JOIN unnest(ARRAY['colorTheme','fontTheme','title','titleAr']) AS k
    WHERE key = 'settings' AND value ? k;
  INSERT INTO public.radar_publications (title, release_date, changelog, categories, settings, created_by)
    VALUES (btrim(_title), coalesce(_release_date, current_date), coalesce(_changelog, ''), coalesce(_cats, '[]'::jsonb), _settings, auth.uid())
    RETURNING id INTO _id;
  INSERT INTO public.radar_publication_items (publication_id, item_id, name, ring, quadrant, data)
    SELECT _id, i.id, coalesce(i.data->>'name', i.id), i.data->>'ring', i.data->>'quadrant', public.sanitize_radar_item(i.data)
    FROM public.radar_items i;
  GET DIAGNOSTICS _n = ROW_COUNT;
  UPDATE public.radar_publications SET item_count = _n,
    checksum = encode(extensions.digest(coalesce((SELECT string_agg(item_id || ':' || data::text, '|' ORDER BY item_id) FROM public.radar_publication_items WHERE publication_id = _id), ''), 'sha256'), 'hex')
    WHERE id = _id;
  INSERT INTO public.admin_activity (user_id, action, target, details) VALUES (auth.uid(), 'edition_draft', _id::text, btrim(_title));
  RETURN _id;
END $function$
;

CREATE OR REPLACE FUNCTION public.radar_current_publication_refresh()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if coalesce((select approved_only from public.radar_publish_policy where id = 1), false) then
    perform public.radar_refresh_public();
  end if;
  return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.radar_discard_draft(_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
 PERFORM public.feature_require_operation('editions');
  IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  DELETE FROM public.radar_publications WHERE id = _id AND status = 'draft';
  IF NOT FOUND THEN RAISE EXCEPTION 'not_a_draft' USING ERRCODE = '22023'; END IF;
END $function$
;

CREATE OR REPLACE FUNCTION public.radar_import_batch(_mode text, _items jsonb, _reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  it jsonb; cur public.radar_items; adds int := 0; updates int := 0; skipped int := 0;
  failures jsonb := '[]'::jsonb; snap uuid; n int := 0;
BEGIN
 PERFORM public.feature_require_operation('excel_import');
  IF auth.uid() IS NULL OR NOT public.can_edit_items(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  IF _mode NOT IN ('add','update','merge') THEN RAISE EXCEPTION 'invalid_mode'; END IF;
  IF jsonb_typeof(_items) <> 'array' OR jsonb_array_length(_items) = 0 OR jsonb_array_length(_items) > 1000 THEN
    RAISE EXCEPTION 'invalid_items'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('radar_import'));

  -- Previous version kept as a restorable snapshot.
  INSERT INTO public.radar_snapshots(created_by, operation, item_count, items)
  SELECT auth.uid(), 'import_' || _mode, count(*), coalesce(jsonb_agg(data order by sort), '[]'::jsonb) FROM public.radar_items
  RETURNING id INTO snap;

  FOR it IN SELECT * FROM jsonb_array_elements(_items) LOOP
    n := n + 1;
    SELECT * INTO cur FROM public.radar_items WHERE id = it->>'id';
    IF (FOUND AND _mode = 'add') OR (NOT FOUND AND _mode = 'update') THEN skipped := skipped + 1; CONTINUE; END IF;
    BEGIN
      IF FOUND THEN
        PERFORM public.radar_mutate_item('update', it, cur.revision, _reason, 'import'); updates := updates + 1;
      ELSE
        PERFORM public.radar_mutate_item('create', it, NULL, _reason, 'import'); adds := adds + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      failures := failures || jsonb_build_object('row', n, 'id', it->>'id', 'name', it->>'name', 'error', SQLERRM);
    END;
  END LOOP;

  IF jsonb_array_length(failures) > 0 THEN
    RAISE EXCEPTION 'import_failed' USING DETAIL = jsonb_build_object('failed', failures, 'total', n)::text;
  END IF;
  RETURN jsonb_build_object('adds', adds, 'updates', updates, 'skipped', skipped, 'total', n, 'snapshot_id', snap);
end $function$
;

CREATE OR REPLACE FUNCTION public.radar_item_status_dates()
 RETURNS TABLE(item_id text, first_seen_at timestamp with time zone, last_reviewed_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  RETURN QUERY
  SELECT p.id::text,
    least(
      (SELECT min(e.created_at) FROM public.radar_change_events e WHERE e.item_id = p.id),
      (SELECT a.created_on::timestamptz FROM public.technology_access_state a WHERE a.item_id = p.id)
    ),
    greatest(
      (SELECT max(r.completed_on)::timestamptz FROM public.technology_review_receipts r WHERE r.item_id = p.id),
      (SELECT max(v.created_at) FROM public.review_events v WHERE v.item_id = p.id AND v.kind = 'reviewed'),
      (SELECT s.last_reviewed::timestamptz FROM public.technology_stewardship s WHERE s.item_id = p.id)
    )
  FROM public.radar_items_public p;
END $function$
;

CREATE OR REPLACE FUNCTION public.radar_items_bump_revision()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN NEW.revision := OLD.revision + 1; RETURN NEW; END $function$
;

CREATE OR REPLACE FUNCTION public.radar_items_quadrant_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE uid uuid := auth.uid();
BEGIN
  IF uid IS NULL THEN RETURN COALESCE(NEW, OLD); END IF; -- service jobs
  IF TG_OP IN ('UPDATE','DELETE') AND NOT public.can_edit_quadrant(uid, OLD.data->>'quadrant') THEN
    RAISE EXCEPTION 'quadrant_not_allowed' USING ERRCODE = '42501', DETAIL = OLD.data->>'quadrant';
  END IF;
  IF TG_OP IN ('INSERT','UPDATE') AND NOT public.can_edit_quadrant(uid, NEW.data->>'quadrant') THEN
    RAISE EXCEPTION 'quadrant_not_allowed' USING ERRCODE = '42501', DETAIL = NEW.data->>'quadrant';
  END IF;
  RETURN COALESCE(NEW, OLD);
END $function$
;

CREATE OR REPLACE FUNCTION public.radar_items_record_event()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _op text; _src text := COALESCE(NULLIF(current_setting('radar.source', true), ''), 'direct');
BEGIN
  IF TG_OP = 'INSERT' THEN _op := CASE WHEN _src LIKE 'restore%' THEN 'restore' ELSE 'create' END;
  ELSIF TG_OP = 'DELETE' THEN _op := 'delete';
  ELSIF OLD.data->>'ring' IS DISTINCT FROM NEW.data->>'ring' OR OLD.data->>'quadrant' IS DISTINCT FROM NEW.data->>'quadrant' THEN _op := 'move';
  ELSE _op := 'update'; END IF;
  INSERT INTO public.radar_change_events(actor, item_id, operation, before, after, reason, source, request_id)
  VALUES (auth.uid(), COALESCE(NEW.id, OLD.id), _op,
    CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE OLD.data END,
    CASE WHEN TG_OP = 'DELETE' THEN NULL ELSE NEW.data END,
    NULLIF(current_setting('radar.reason', true), ''), _src,
    NULLIF(current_setting('radar.request_id', true), '')::uuid);
  RETURN NULL;
END $function$
;

CREATE OR REPLACE FUNCTION public.radar_logo_valid(_logo jsonb)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT _logo IS NULL OR jsonb_typeof(_logo) = 'null'
    OR (jsonb_typeof(_logo) = 'string' AND (
         _logo #>> '{}' = ''
      OR _logo #>> '{}' ~ '^/brand/logo-[a-z0-9-]{8,64}\.(png|jpe?g|webp)$'
      OR _logo #>> '{}' ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$'));
$function$
;

CREATE OR REPLACE FUNCTION public.radar_metrics(_from date, _to date, _tz text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _start timestamptz; _end timestamptz; _r jsonb;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF _from IS NULL OR _to IS NULL OR _to < _from OR _to - _from > 731 THEN RAISE EXCEPTION 'invalid_range' USING ERRCODE = '22023'; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = _tz) THEN RAISE EXCEPTION 'invalid_timezone' USING ERRCODE = '22023'; END IF;
  _start := (_from::timestamp) AT TIME ZONE _tz;
  _end := ((_to + 1)::timestamp) AT TIME ZONE _tz;
  SELECT jsonb_build_object(
    'hourly', (SELECT jsonb_build_object('views', coalesce(sum(views),0), 'searches', coalesce(sum(searches),0), 'tech_views', coalesce(sum(tech_views),0))
               FROM radar_event_hourly WHERE hour >= _start AND hour < _end),
    'series', (SELECT coalesce(jsonb_agg(jsonb_build_object('day', d, 'views', v, 'searches', s, 'tech_views', t) ORDER BY d), '[]'::jsonb) FROM (
                 SELECT g::date d,
                   coalesce(sum(h.views),0) v, coalesce(sum(h.searches),0) s, coalesce(sum(h.tech_views),0) t
                 FROM generate_series(_from, _to, interval '1 day') g
                 LEFT JOIN radar_event_hourly h ON (h.hour AT TIME ZONE _tz)::date = g::date
                 GROUP BY g) x),
    'daily_utc', (SELECT jsonb_build_object('views', coalesce(sum(views),0), 'searches', coalesce(sum(searches),0), 'tech_views', coalesce(sum(tech_views),0),
                    'unique_visitors_est', coalesce(sum(unique_visitors),0), 'duplicates', coalesce(sum(duplicates),0),
                    'throttled', coalesce(sum(throttled),0), 'rejected', coalesce(sum(rejected),0), 'estimated_days', count(*) FILTER (WHERE estimated), 'days_with_data', count(*))
                  FROM radar_event_daily WHERE day BETWEEN _from AND _to),
    'signed_in_users', (SELECT count(DISTINCT user_id) FROM admin_activity WHERE action = 'sign_in' AND created_at >= _start AND created_at < _end),
    'top_technologies', (SELECT coalesce(jsonb_agg(jsonb_build_object('item_id', item_id, 'views', v) ORDER BY v DESC), '[]'::jsonb) FROM (
                 SELECT item_id, sum(views) v FROM radar_item_daily WHERE day BETWEEN _from AND _to GROUP BY item_id ORDER BY 2 DESC LIMIT 50) t),
    'tech_series', (SELECT coalesce(jsonb_agg(jsonb_build_object('day', day, 'item_id', item_id, 'views', views)), '[]'::jsonb)
                 FROM radar_item_daily WHERE day BETWEEN _from AND _to),
    'retention', jsonb_build_object(
      'daily_since', (SELECT min(day) FROM radar_event_daily),
      'hourly_since', (SELECT min(hour) FROM radar_event_hourly),
      'raw_since', (SELECT min(created_at) FROM radar_events),
      'last_event', (SELECT max(hour) FROM radar_event_hourly))
  ) INTO _r;
  RETURN _r;
END $function$
;

CREATE OR REPLACE FUNCTION public.radar_mutate_item(_op text, _item jsonb, _expected_revision integer, _reason text, _source text DEFAULT 'manage'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE r public.radar_items; patch jsonb;
BEGIN
 PERFORM public.feature_require_operation('tech_detail');
 IF _op='create' AND _source IN ('manage','modal') AND public.technology_explicit_quadrant(auth.uid(),_item->>'quadrant') THEN
   IF EXISTS(SELECT 1 FROM public.radar_items WHERE id=_item->>'id') THEN RAISE EXCEPTION 'already_exists'; END IF;
   -- Never overwrite a known identity's provenance after delete/re-add or restore.
   INSERT INTO public.technology_access_state(item_id,creator_id,owner_id,created_on)
   VALUES(_item->>'id',auth.uid(),auth.uid(),current_date) ON CONFLICT DO NOTHING;
 END IF;
 IF _op IN ('update','move') AND NOT public.can_edit_items(auth.uid()) THEN
   SELECT * INTO r FROM public.radar_items WHERE id=_item->>'id' FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
   SELECT coalesce(jsonb_object_agg(key,value),'{}') INTO patch FROM jsonb_each(_item)
   WHERE key NOT IN ('id','status','history') AND value IS DISTINCT FROM r.data->key;
   RETURN public.technology_patch(r.id,patch,_expected_revision,_reason);
 END IF;
 RETURN public.technology_mutate_base(_op,_item,_expected_revision,_reason,_source);
END $function$
;

CREATE OR REPLACE FUNCTION public.radar_prepublish_check()
 RETURNS TABLE(level text, code text, item_id text, message text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF NOT (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'editor')) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  RETURN QUERY
  SELECT 'error', 'missing_name', i.id, 'Item has no name'
    FROM radar_items i WHERE coalesce(btrim(i.data->>'name'),'') = ''
  UNION ALL
  SELECT 'error', 'invalid_ring', i.id, 'Ring "' || coalesce(i.data->>'ring','') || '" is not Adopt/Trial/Assess/Hold'
    FROM radar_items i WHERE coalesce(i.data->>'ring','') NOT IN ('adopt','trial','assess','hold')
  UNION ALL
  SELECT 'error', 'duplicate_name', min(i.id), 'Name used by ' || count(*) || ' items: ' || min(i.data->>'name')
    FROM radar_items i WHERE coalesce(btrim(i.data->>'name'),'') <> ''
    GROUP BY lower(btrim(i.data->>'name')) HAVING count(*) > 1
  UNION ALL
  SELECT 'error', 'public_leak', p.id, 'Public copy contains an internal ADR link'
    FROM radar_items_public p WHERE p.data ? 'adrUrl'
  UNION ALL
  SELECT 'warning', 'missing_description', i.id, 'No English or Arabic description'
    FROM radar_items i WHERE coalesce(btrim(i.data->>'description'),'') = '' AND coalesce(btrim(i.data->>'descriptionAr'),'') = ''
  UNION ALL
  SELECT 'warning', 'missing_rationale', i.id, 'Adopt/Hold item without a rationale'
    FROM radar_items i WHERE i.data->>'ring' IN ('adopt','hold')
      AND coalesce(btrim(i.data->>'rationale'),'') = '' AND coalesce(btrim(i.data->>'rationaleAr'),'') = ''
  UNION ALL
  SELECT 'warning', 'review_overdue', s.item_id, 'Review overdue since ' || s.next_review::date
    FROM technology_stewardship s WHERE s.next_review < now()
  UNION ALL
  SELECT 'warning', 'pending_request', r.id::text, 'Approved request not yet published'
    FROM technology_requests r WHERE r.status = 'approved' AND r.published_at IS NULL;
END $function$
;

CREATE OR REPLACE FUNCTION public.radar_publications_immutable()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF TG_TABLE_NAME = 'radar_publications' THEN
    IF OLD.status = 'published' THEN RAISE EXCEPTION 'published_edition_immutable' USING ERRCODE = '42501'; END IF;
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF EXISTS (SELECT 1 FROM public.radar_publications p WHERE p.id = OLD.publication_id AND p.status = 'published') THEN
    RAISE EXCEPTION 'published_edition_immutable' USING ERRCODE = '42501';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $function$
;

CREATE OR REPLACE FUNCTION public.radar_publish(_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _p public.radar_publications; _ed int;
BEGIN
 PERFORM public.feature_require_operation('editions');
  IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('radar_publish'));
  SELECT * INTO _p FROM public.radar_publications WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002'; END IF;
  IF _p.status = 'published' THEN RETURN jsonb_build_object('id', _id, 'edition', _p.edition, 'replayed', true); END IF;
  SELECT coalesce(max(edition), 0) + 1 INTO _ed FROM public.radar_publications;
  UPDATE public.radar_publications SET status = 'published', edition = _ed, published_by = auth.uid(), published_at = now() WHERE id = _id;
  INSERT INTO public.radar_current_publication (id, publication_id, switched_by, reason) VALUES (1, _id, auth.uid(), 'publish')
    ON CONFLICT (id) DO UPDATE SET publication_id = EXCLUDED.publication_id, switched_by = EXCLUDED.switched_by, switched_at = now(), reason = 'publish';
  INSERT INTO public.admin_activity (user_id, action, target, details) VALUES (auth.uid(), 'edition_publish', _id::text, 'edition ' || _ed);
  RETURN jsonb_build_object('id', _id, 'edition', _ed, 'replayed', false);
END $function$
;

CREATE OR REPLACE FUNCTION public.radar_refresh_public()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare approved boolean; cur uuid; n integer;
begin
  select approved_only into approved from public.radar_publish_policy where id = 1;
  select publication_id into cur from public.radar_current_publication where id = 1;
  delete from public.radar_items_public where id is not null;
  if coalesce(approved, false) and cur is not null then
    insert into public.radar_items_public(id, data, sort, updated_at)
    select pi.item_id, public.sanitize_radar_item(pi.data), (row_number() over (order by pi.name))::int, now()
    from public.radar_publication_items pi where pi.publication_id = cur;
  else
    insert into public.radar_items_public(id, data, sort, updated_at)
    select i.id, public.sanitize_radar_item(i.data), i.sort, i.updated_at from public.radar_items i;
  end if;
  get diagnostics n = row_count;
  return n;
end $function$
;

CREATE OR REPLACE FUNCTION public.radar_relations_public()
 RETURNS TABLE(source text, target text, type text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  WITH edges AS (
    SELECT s.item_id AS source, r.value->>'target' AS target, r.value->>'type' AS type
    FROM public.technology_stewardship s
    CROSS JOIN LATERAL jsonb_array_elements(
      CASE WHEN jsonb_typeof(s.relations) = 'array' THEN s.relations ELSE '[]'::jsonb END) AS r(value)
    WHERE jsonb_typeof(r.value) = 'object'
    UNION
    SELECT s.item_id, d.target, 'depends_on'
    FROM public.technology_stewardship s
    CROSS JOIN LATERAL unnest(s.dependencies) AS d(target)
  )
  SELECT e.source, e.target, e.type
  FROM edges e
  WHERE public.feature_enabled('dependencies')
    AND e.type IN ('depends_on', 'replaces', 'integrates_with')
    AND e.target IS NOT NULL
    AND e.source <> e.target
    AND EXISTS (SELECT 1 FROM public.radar_items_public p WHERE p.id = e.source)
    AND EXISTS (SELECT 1 FROM public.radar_items_public p WHERE p.id = e.target)
  ORDER BY e.source, e.target, e.type
  LIMIT 5000;
$function$
;

CREATE OR REPLACE FUNCTION public.radar_replace_all(_operation text, _items jsonb, _categories jsonb, _settings jsonb, _idempotency_key text, _simulate_failure boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  _uid uuid := auth.uid();
  _prev jsonb;
  _snap uuid;
  _cats jsonb;
  _cat_ids text[];
  _ids text[];
  _old_ids text[];
  _result jsonb;
  _it jsonb;
BEGIN
  IF _uid IS NULL OR NOT public.has_role(_uid, 'admin') THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  IF _operation NOT IN ('replace_all','restore_defaults','restore_backup','restore_snapshot','import_replace') THEN RAISE EXCEPTION 'invalid_operation'; END IF;
  IF _idempotency_key IS NULL OR length(_idempotency_key) NOT BETWEEN 8 AND 100 THEN RAISE EXCEPTION 'invalid_idempotency_key'; END IF;

  SELECT result INTO _prev FROM public.radar_replace_ops WHERE idempotency_key = _idempotency_key;
  IF _prev IS NOT NULL THEN RETURN _prev || '{"replayed":true}'; END IF;

  PERFORM pg_advisory_xact_lock(hashtext('radar_replace_all'));
  LOCK TABLE public.radar_items IN SHARE ROW EXCLUSIVE MODE;
  SELECT result INTO _prev FROM public.radar_replace_ops WHERE idempotency_key = _idempotency_key;
  IF _prev IS NOT NULL THEN RETURN _prev || '{"replayed":true}'; END IF;

  IF jsonb_typeof(_items) <> 'array' OR jsonb_array_length(_items) > 2000 THEN RAISE EXCEPTION 'invalid_items'; END IF;
  IF octet_length(_items::text) > 4194304 THEN RAISE EXCEPTION 'payload_too_large'; END IF;
  _cats := COALESCE(_categories, (SELECT value FROM public.radar_config WHERE key = 'categories'));
  IF _cats IS NULL OR jsonb_typeof(_cats) <> 'array' OR jsonb_array_length(_cats) = 0 OR jsonb_array_length(_cats) > 12 THEN RAISE EXCEPTION 'invalid_categories'; END IF;
  SELECT array_agg(c->>'id') INTO _cat_ids FROM jsonb_array_elements(_cats) c;
  IF EXISTS (SELECT 1 FROM unnest(_cat_ids) x WHERE x IS NULL OR x = '') OR cardinality(_cat_ids) <> (SELECT count(DISTINCT x) FROM unnest(_cat_ids) x) THEN RAISE EXCEPTION 'invalid_categories'; END IF;
  IF _settings IS NOT NULL AND jsonb_typeof(_settings) <> 'object' THEN RAISE EXCEPTION 'invalid_settings'; END IF;
  FOR _it IN SELECT * FROM jsonb_array_elements(_items) LOOP
    IF jsonb_typeof(_it) <> 'object' OR COALESCE(_it->>'id','') = '' OR length(_it->>'id') > 120 OR COALESCE(_it->>'name','') = ''
       OR NOT (_it->>'ring' = ANY (ARRAY['adopt','trial','assess','hold']))
       OR NOT (_it->>'quadrant' = ANY (_cat_ids)) THEN
      RAISE EXCEPTION 'invalid_item: %', left(COALESCE(_it->>'id', '?'), 120);
    END IF;
    PERFORM public.radar_validate_item_fields(_it);
  END LOOP;
  SELECT array_agg(e->>'id') INTO _ids FROM jsonb_array_elements(_items) e;
  IF COALESCE(cardinality(_ids),0) <> (SELECT count(DISTINCT x) FROM unnest(_ids) x) THEN RAISE EXCEPTION 'duplicate_item_ids'; END IF;

  SELECT array_agg(id) INTO _old_ids FROM public.radar_items;
  INSERT INTO public.radar_snapshots(created_by, operation, item_count, items, categories, settings)
  SELECT _uid, _operation, count(*), COALESCE(jsonb_agg(data ORDER BY sort, updated_at), '[]'::jsonb),
    (SELECT value FROM public.radar_config WHERE key = 'categories'), (SELECT value FROM public.radar_config WHERE key = 'settings')
  FROM public.radar_items RETURNING id INTO _snap;

  PERFORM set_config('radar.source', CASE WHEN _operation LIKE 'restore%' THEN _operation ELSE 'import' END, true);
  PERFORM set_config('radar.reason', _operation, true);
  DELETE FROM public.radar_items WHERE id IS NOT NULL;
  INSERT INTO public.radar_items(id, data, sort, updated_at)
  SELECT e->>'id', e, (o - 1)::int, now() FROM jsonb_array_elements(_items) WITH ORDINALITY AS t(e, o);
  IF _categories IS NOT NULL THEN
    INSERT INTO public.radar_config(key, value, updated_at) VALUES ('categories', _categories, now())
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();
  END IF;
  IF _settings IS NOT NULL THEN
    INSERT INTO public.radar_config(key, value, updated_at) VALUES ('settings', _settings, now())
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();
  END IF;

  _result := jsonb_build_object('snapshot_id', _snap, 'operation', _operation,
    'items', COALESCE(cardinality(_ids),0),
    'added', (SELECT count(*) FROM unnest(COALESCE(_ids,'{}')) x WHERE NOT x = ANY (COALESCE(_old_ids,'{}'))),
    'deleted', (SELECT count(*) FROM unnest(COALESCE(_old_ids,'{}')) x WHERE NOT x = ANY (COALESCE(_ids,'{}'))));
  INSERT INTO public.admin_activity(user_id, email, action, target, details)
  VALUES (_uid, (SELECT email FROM auth.users WHERE id = _uid), _operation, 'radar', _result::text);
  INSERT INTO public.radar_replace_ops(idempotency_key, created_by, result) VALUES (_idempotency_key, _uid, _result);

  IF _simulate_failure THEN RAISE EXCEPTION 'simulated_failure'; END IF;
  RETURN _result;
END $function$
;

CREATE OR REPLACE FUNCTION public.radar_restore_snapshot(_snapshot_id uuid, _idempotency_key text, _simulate_failure boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _s public.radar_snapshots;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  SELECT * INTO _s FROM public.radar_snapshots WHERE id = _snapshot_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'snapshot_not_found'; END IF;
  RETURN public.radar_replace_all('restore_snapshot', _s.items, _s.categories, _s.settings, _idempotency_key, _simulate_failure);
END $function$
;

CREATE OR REPLACE FUNCTION public.radar_set_current_edition(_id uuid, _reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
 PERFORM public.feature_require_operation('editions');
  IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF _reason IS NULL OR char_length(btrim(_reason)) < 3 THEN RAISE EXCEPTION 'reason_required' USING ERRCODE = '22023'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('radar_publish'));
  IF NOT EXISTS (SELECT 1 FROM public.radar_publications WHERE id = _id AND status = 'published') THEN
    RAISE EXCEPTION 'not_published' USING ERRCODE = '22023'; END IF;
  UPDATE public.radar_current_publication SET publication_id = _id, switched_by = auth.uid(), switched_at = now(), reason = btrim(_reason) WHERE id = 1;
  INSERT INTO public.admin_activity (user_id, action, target, details) VALUES (auth.uid(), 'edition_rollback', _id::text, btrim(_reason));
END $function$
;

CREATE OR REPLACE FUNCTION public.radar_set_publish_policy(_approved_only boolean)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare n integer;
begin
  IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('radar_publish'));
  IF _approved_only AND NOT EXISTS (
    SELECT 1 FROM public.radar_current_publication c JOIN public.radar_publications p ON p.id = c.publication_id
    WHERE c.id = 1 AND p.status = 'published') THEN
    RAISE EXCEPTION 'no_published_edition' USING ERRCODE = '22023';
  END IF;
  UPDATE public.radar_publish_policy SET approved_only = _approved_only, updated_at = now(), updated_by = auth.uid() WHERE id = 1;
  n := public.radar_refresh_public();
  INSERT INTO public.admin_activity (user_id, action, target, details)
  VALUES (auth.uid(), 'publish_policy', case when _approved_only then 'approved_only' else 'live' end, n::text || ' public items');
  RETURN n;
end $function$
;

CREATE OR REPLACE FUNCTION public.radar_sso_domain()
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT CASE WHEN coalesce((value->>'ssoEnabled')::boolean, false) THEN nullif(value->>'ssoDomain', '') END
  FROM public.radar_config WHERE key = 'settings';
$function$
;

CREATE OR REPLACE FUNCTION public.radar_sync_batch(_items jsonb, _reason text, _ref text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  actor uuid; it jsonb; cur_rev int; conflicts jsonb := '[]'::jsonb; clean jsonb := '[]'::jsonb; res jsonb;
begin
  IF coalesce(length(trim(_reason)), 0) < 3 THEN RAISE EXCEPTION 'reason_required'; END IF;
  SELECT r.user_id INTO actor FROM public.user_roles r
   WHERE r.role::text = 'admin' AND public.can_edit_items(r.user_id)
   ORDER BY r.user_id LIMIT 1;
  IF actor IS NULL THEN RAISE EXCEPTION 'no_active_admin'; END IF;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', actor, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', actor::text, true);
  PERFORM pg_advisory_xact_lock(hashtext('radar_import'));

  IF jsonb_typeof(_items) <> 'array' THEN RAISE EXCEPTION 'invalid_items'; END IF;
  FOR it IN SELECT * FROM jsonb_array_elements(_items) LOOP
    IF it ? 'revision' THEN
      SELECT revision INTO cur_rev FROM public.radar_items WHERE id = it->>'id';
      IF FOUND AND cur_rev IS DISTINCT FROM (it->>'revision')::int THEN
        conflicts := conflicts || jsonb_build_object('id', it->>'id', 'expected', (it->>'revision')::int, 'current', cur_rev);
      END IF;
    END IF;
    clean := clean || jsonb_build_array(it - 'revision');
  END LOOP;
  IF jsonb_array_length(conflicts) > 0 THEN
    RAISE EXCEPTION 'revision_conflict' USING DETAIL = jsonb_build_object('conflicts', conflicts)::text;
  END IF;

  res := public.radar_import_batch('merge', clean, left(_reason, 400));
  INSERT INTO admin_activity(user_id, email, action, target, details, source, outcome)
  VALUES (actor, (SELECT email FROM auth.users WHERE id = actor), 'radar.git_sync', left(coalesce(_ref, ''), 200),
          left('source=Git CI/CD Pipeline; adds=' || (res->>'adds') || '; updates=' || (res->>'updates') || '; reason=' || _reason, 500),
          'server', 'success');
  RETURN res;
end $function$
;

CREATE OR REPLACE FUNCTION public.radar_sync_git(_items jsonb, _reason text, _ref text, _remove_missing boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  mode text; actor uuid; it jsonb; cur public.radar_items; direct jsonb := '[]'::jsonb;
  ids uuid[] := '{}'; rid uuid; res jsonb := '{}'::jsonb; conflicts jsonb := '[]'::jsonb; why text;
BEGIN
 PERFORM public.feature_require_operation('git_sync');
  SELECT git_sync_mode INTO mode FROM public.governance_policy WHERE id;
  IF coalesce(mode,'proposal') = 'direct' THEN
    RETURN public.radar_sync_batch(_items, _reason, _ref) || jsonb_build_object('mode','direct','requests','[]'::jsonb);
  END IF;
  IF coalesce(length(trim(_reason)), 0) < 3 THEN RAISE EXCEPTION 'reason_required'; END IF;
  IF jsonb_typeof(_items) <> 'array' THEN RAISE EXCEPTION 'invalid_items'; END IF;
  SELECT r.user_id INTO actor FROM public.user_roles r
   WHERE r.role::text = 'admin' AND public.can_edit_items(r.user_id) ORDER BY r.user_id LIMIT 1;
  IF actor IS NULL THEN RAISE EXCEPTION 'no_active_admin'; END IF;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', actor, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', actor::text, true);
  PERFORM pg_advisory_xact_lock(hashtext('radar_import'));
  why := left('Git CI/CD: ' || _reason || CASE WHEN coalesce(_ref,'') <> '' THEN ' (' || _ref || ')' ELSE '' END, 400);

  FOR it IN SELECT * FROM jsonb_array_elements(_items) LOOP
    SELECT * INTO cur FROM public.radar_items WHERE id = it->>'id';
    IF FOUND AND it ? 'revision' AND cur.revision IS DISTINCT FROM (it->>'revision')::int THEN
      conflicts := conflicts || jsonb_build_object('id', it->>'id', 'expected', (it->>'revision')::int, 'current', cur.revision);
      CONTINUE;
    END IF;
    IF NOT FOUND THEN
      INSERT INTO public.technology_requests(user_id, kind, item_id, payload, stage, status)
      VALUES (actor, 'add', NULL, jsonb_build_object('requester','Git CI/CD','source','git','ref',_ref,'reason',why,
        'name',it->>'name','quadrant',it->>'quadrant','ring',it->>'ring','proposedId',it->>'id','description',coalesce(it->>'description',''),
        'item', it - 'revision' - 'id' - 'pos'), 'committee', 'pending') RETURNING id INTO rid;
      ids := ids || rid;
    ELSIF cur.data->>'ring' IS DISTINCT FROM it->>'ring' THEN
      INSERT INTO public.technology_requests(user_id, kind, item_id, payload, stage, status)
      VALUES (actor, 'move', cur.id, jsonb_build_object('requester','Git CI/CD','source','git','ref',_ref,'reason',why,
        'name',cur.data->>'name','quadrant',cur.data->>'quadrant','fromRing',cur.data->>'ring','ring',it->>'ring'), 'committee', 'pending') RETURNING id INTO rid;
      ids := ids || rid;
      direct := direct || jsonb_build_array((it - 'revision') || jsonb_build_object('ring', cur.data->>'ring', 'quadrant', cur.data->>'quadrant'));
    ELSE
      direct := direct || jsonb_build_array((it - 'revision') || jsonb_build_object('quadrant', cur.data->>'quadrant'));
    END IF;
  END LOOP;
  IF jsonb_array_length(conflicts) > 0 THEN
    RAISE EXCEPTION 'revision_conflict' USING DETAIL = jsonb_build_object('conflicts', conflicts)::text;
  END IF;

  IF _remove_missing THEN
    FOR cur IN SELECT * FROM public.radar_items ri
      WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(_items) x WHERE x->>'id' = ri.id) LOOP
      INSERT INTO public.technology_requests(user_id, kind, item_id, payload, stage, status)
      VALUES (actor, 'remove', cur.id, jsonb_build_object('requester','Git CI/CD','source','git','ref',_ref,'reason',why,
        'name',cur.data->>'name','quadrant',cur.data->>'quadrant','fromRing',cur.data->>'ring','ring',cur.data->>'ring'), 'committee', 'pending') RETURNING id INTO rid;
      ids := ids || rid;
    END LOOP;
  END IF;

  UPDATE public.technology_requests t SET stage='committee',
    stage_due_at = now() + make_interval(days => coalesce(((SELECT sla_days FROM public.governance_policy WHERE id)->>'committee')::int, 7))
   WHERE t.id = ANY(ids);
  IF jsonb_array_length(direct) > 0 THEN
    res := public.radar_import_batch('update', direct, left(why, 400));
  END IF;
  INSERT INTO admin_activity(user_id, email, action, target, details, source, outcome)
  VALUES (actor, (SELECT email FROM auth.users WHERE id = actor), 'radar.git_sync', left(coalesce(_ref, ''), 200),
          left('source=Git CI/CD Pipeline; mode=proposal; requests=' || coalesce(array_length(ids,1),0) || '; text_updates=' || coalesce(res->>'updates','0') || '; reason=' || _reason, 500),
          'server', 'success');
  RETURN jsonb_build_object('mode','proposal','adds',0,'updates',coalesce((res->>'updates')::int,0),'skipped',0,
    'total',jsonb_array_length(_items),'snapshot_id',res->'snapshot_id','requests',to_jsonb(ids));
END $function$
;

CREATE OR REPLACE FUNCTION public.radar_validate_item_fields(_data jsonb)
 RETURNS void
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  _f text;
  _m int;
  _limits jsonb := '{"id":120,"name":120,"nameAr":120,"badge":60,"badgeAr":60,"description":5000,"descriptionAr":5000,"rationale":5000,"rationaleAr":5000,"recommendedAlternative":2000,"whenToUse":2000,"whenNotToUse":2000,"techChampion":120,"teamsUsing":500,"license":120,"securityStatus":120,"nextReviewDate":10,"documentationUrl":2048,"adrUrl":2048}';
  _link text;
  _tags jsonb;
  _t jsonb;
BEGIN
  IF jsonb_typeof(_data) <> 'object' THEN RAISE EXCEPTION 'invalid_item'; END IF;
  FOR _f, _m IN SELECT key, value::int FROM jsonb_each_text(_limits) LOOP
    IF length(COALESCE(_data ->> _f, '')) > _m THEN
      RAISE EXCEPTION 'field_too_long: %', _f;
    END IF;
  END LOOP;
  IF COALESCE(_data ->> 'nextReviewDate', '') <> '' AND _data ->> 'nextReviewDate' !~ '^\d{4}-\d{2}-\d{2}$' THEN
    RAISE EXCEPTION 'invalid_field: nextReviewDate';
  END IF;
  FOR _f IN SELECT unnest(ARRAY['documentationUrl', 'adrUrl']) LOOP
    _link := COALESCE(_data ->> _f, '');
    IF _link <> '' AND (_link !~ '^https://' OR _link ~ '^https://[^/]*@') THEN
      RAISE EXCEPTION 'invalid_link: %', _f;
    END IF;
  END LOOP;
  _tags := CASE WHEN jsonb_typeof(_data -> 'tags') = 'array' THEN _data -> 'tags' ELSE '[]'::jsonb END;
  IF jsonb_array_length(_tags) > 30 THEN RAISE EXCEPTION 'too_many_tags'; END IF;
  FOR _t IN SELECT * FROM jsonb_array_elements(_tags) LOOP
    IF jsonb_typeof(_t) <> 'string' OR length(_t #>> '{}') > 60 THEN
      RAISE EXCEPTION 'invalid_tag';
    END IF;
  END LOOP;
  IF jsonb_typeof(_data -> 'history') = 'array' AND jsonb_array_length(_data -> 'history') > 50 THEN
    RAISE EXCEPTION 'history_too_long';
  END IF;
END
$function$
;

CREATE OR REPLACE FUNCTION public.recovery_admin_eligible(_uid uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  WITH active AS (
    SELECT ur.user_id FROM public.user_roles ur JOIN auth.users u ON u.id = ur.user_id
    WHERE ur.role = 'admin' AND (u.banned_until IS NULL OR u.banned_until <= now())
  )
  SELECT EXISTS (SELECT 1 FROM active WHERE user_id = _uid)
      OR (EXISTS (SELECT 1 FROM public.admin_bootstrap b JOIN auth.users u ON u.id = b.user_id
                  WHERE b.user_id = _uid AND (u.banned_until IS NULL OR u.banned_until <= now()))
          AND NOT EXISTS (SELECT 1 FROM active))
$function$
;

CREATE OR REPLACE FUNCTION public.recovery_attempt_hit(_client text, _scope text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _win timestamptz := to_timestamp(floor(extract(epoch FROM now()) / 900) * 900); _count integer; _ep text;
BEGIN
  IF _client IS NULL OR length(_client) <> 64 OR _scope NOT IN ('ip','email') THEN
    RETURN jsonb_build_object('allowed', false, 'count', 0);
  END IF;
  _ep := 'recovery:' || _scope;
  INSERT INTO api_rate_limits(client_hash, endpoint, window_start, request_count)
  VALUES (_client, _ep, _win, 1)
  ON CONFLICT (client_hash, endpoint, window_start) DO UPDATE SET request_count = api_rate_limits.request_count + 1
  RETURNING request_count INTO _count;
  IF _count > 5 THEN
    UPDATE api_rate_limits SET limited_count = limited_count + 1 WHERE client_hash = _client AND endpoint = _ep AND window_start = _win;
  END IF;
  RETURN jsonb_build_object('allowed', _count <= 5, 'count', _count, 'reset', extract(epoch FROM _win + interval '15 minutes')::bigint);
END $function$
;

CREATE OR REPLACE FUNCTION public.reply_technology_request(_id uuid, _message text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE req public.technology_requests;
BEGIN
 PERFORM public.feature_require_operation('requests');
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 IF NOT public.request_owner_eligible(auth.uid()) THEN RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501'; END IF;
 IF length(coalesce(trim(_message),'')) NOT BETWEEN 1 AND 5000 THEN RAISE EXCEPTION 'Reply is required'; END IF;
 SELECT * INTO req FROM public.technology_requests WHERE id=_id AND user_id=auth.uid() FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Request not found'; END IF;
 IF req.status<>'needs_info' THEN RAISE EXCEPTION 'This request is not awaiting information'; END IF;
 UPDATE public.technology_requests SET status='pending',updated_at=now(),conversation=conversation||jsonb_build_array(jsonb_build_object('author','requester','userId',auth.uid(),'action','reply','message',trim(_message),'date',now())) WHERE id=req.id;
 INSERT INTO public.request_decisions(request_id,round,stage,action,actor_id,reason) VALUES(req.id,req.round,req.stage,'reply',auth.uid(),trim(_message));
END $function$
;

CREATE OR REPLACE FUNCTION public.request_act(_id uuid, _action text, _reason text, _expected_revision integer DEFAULT NULL::integer, _assignee uuid DEFAULT NULL::uuid, _financial boolean DEFAULT NULL::boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
 uid uuid := auth.uid(); req public.technology_requests; p public.governance_policy;
 is_admin boolean; is_member boolean; is_owner boolean; why text := trim(coalesce(_reason,''));
 applied text;
BEGIN
 PERFORM public.feature_require_operation('requests');
 IF uid IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 IF _action IS NULL OR _action NOT IN ('comment','assign','set_financial','advance','approve','needs_info','reject','publish','reopen','attach') THEN RAISE EXCEPTION 'Invalid action'; END IF;
 IF length(why) > 5000 THEN RAISE EXCEPTION 'Reason is too long'; END IF;
 SELECT * INTO req FROM public.technology_requests WHERE id=_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Request not found'; END IF;
 SELECT * INTO p FROM public.governance_policy WHERE id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Governance policy is not configured'; END IF;
 is_admin := public.is_active_admin(uid); is_member := public.can_edit_items(uid);
 is_owner := req.user_id = uid AND public.request_owner_eligible(uid);
 IF NOT (is_member OR is_owner) THEN RAISE EXCEPTION 'Not allowed'; END IF;
 IF _action NOT IN ('comment','attach') AND _expected_revision IS DISTINCT FROM req.revision THEN
  RAISE EXCEPTION 'This request was changed by another reviewer; reload and try again';
 END IF;
 IF _action IN ('comment','needs_info','reject','publish','reopen') AND length(why)=0 THEN RAISE EXCEPTION 'A human-readable reason is required'; END IF;
 IF _action IN ('approve','needs_info','reject','publish') AND is_owner AND NOT p.allow_self_approval THEN
  RAISE EXCEPTION 'Requesters cannot review their own request';
 END IF;

 IF _action IN ('comment','attach') THEN
  NULL;
 ELSIF _action IN ('assign','advance','set_financial') THEN
  -- Committee review retired (Oct 2026): no reviewer assignment or stage steps.
  RAISE EXCEPTION 'Committee review has been retired; an admin decides requests directly';
 ELSIF _action='approve' THEN
  IF NOT is_admin THEN RAISE EXCEPTION 'Only admins can approve requests'; END IF;
  IF req.status NOT IN ('pending','needs_info') OR req.stage='decided' THEN RAISE EXCEPTION 'Request is already decided'; END IF;
  UPDATE public.technology_requests SET status='approved', stage='decided', decided_at=now(), stage_due_at=NULL, updated_at=now(), conversation=conversation||jsonb_build_array(jsonb_build_object('author','admin','userId',uid,'action','approved','message',coalesce(nullif(why,''),'Approved by admin'),'date',now())) WHERE id=req.id;
 ELSIF _action='needs_info' THEN
  IF NOT is_admin THEN RAISE EXCEPTION 'Only admins can decide requests'; END IF;
  IF req.status<>'pending' OR req.stage='decided' THEN RAISE EXCEPTION 'Request is not under review'; END IF;
  UPDATE public.technology_requests SET status='needs_info', updated_at=now(), conversation=conversation||jsonb_build_array(jsonb_build_object('author','admin','userId',uid,'action','needs_info','message',why,'date',now())) WHERE id=req.id;
 ELSIF _action='reject' THEN
  IF NOT is_admin THEN RAISE EXCEPTION 'Only admins can decide requests'; END IF;
  IF req.status NOT IN ('pending','needs_info') OR req.stage='decided' THEN RAISE EXCEPTION 'Request is already decided'; END IF;
  UPDATE public.technology_requests SET status='rejected', stage='decided', decided_at=now(), stage_due_at=NULL, updated_at=now(), conversation=conversation||jsonb_build_array(jsonb_build_object('author','admin','userId',uid,'action','rejected','message',why,'date',now())) WHERE id=req.id;
 ELSIF _action='publish' THEN
  IF NOT is_admin THEN RAISE EXCEPTION 'Only admins can publish'; END IF;
  IF req.published_at IS NOT NULL THEN RAISE EXCEPTION 'Request is already published'; END IF;
  IF req.status<>'approved' THEN RAISE EXCEPTION 'Request must be approved before publishing'; END IF;
  applied := public.technology_request_apply(req.id);
  UPDATE public.technology_requests SET item_id=applied, published_at=now(), published_by=uid, updated_at=now(), conversation=conversation||jsonb_build_array(jsonb_build_object('author','admin','userId',uid,'action','published','message',why,'date',now())) WHERE id=req.id;
 ELSIF _action='reopen' THEN
  IF NOT is_admin THEN RAISE EXCEPTION 'Admins only'; END IF;
  IF NOT p.allow_reopen THEN RAISE EXCEPTION 'Reopening is disabled by policy'; END IF;
  IF req.status<>'rejected' THEN RAISE EXCEPTION 'Only rejected requests can be reopened'; END IF;
  UPDATE public.technology_requests SET status='pending', stage='triage', round=round+1, decided_at=NULL, stage_due_at=now()+make_interval(days=>coalesce((p.sla_days->>'triage')::int,2)), updated_at=now() WHERE id=req.id;
 END IF;

 INSERT INTO public.request_decisions(request_id,round,stage,action,actor_id,reason,details)
  VALUES(req.id, CASE WHEN _action='reopen' THEN req.round+1 ELSE req.round END, req.stage, _action, uid, why,
   jsonb_strip_nulls(jsonb_build_object('item_id',applied)));

 IF _action IN ('approve','reject','publish','reopen','needs_info') THEN
  INSERT INTO public.admin_activity(user_id,action,target,details) VALUES(uid,'technology_request_'||_action,req.id::text,left(why,1000));
 END IF;
 SELECT * INTO req FROM public.technology_requests WHERE id=_id;
 RETURN jsonb_build_object('id',req.id,'status',req.status,'stage',req.stage,'revision',req.revision,'item_id',req.item_id);
END $function$
;

CREATE OR REPLACE FUNCTION public.request_committee_agenda_sync()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.source_kind = 'request' AND NEW.source_ref IS NOT NULL THEN
      UPDATE public.technology_requests SET committee_outcome = 'pending', updated_at = now()
      WHERE id::text = NEW.source_ref AND status IN ('pending','needs_info')
        AND committee_outcome IS DISTINCT FROM 'pending';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.source_kind = 'request' AND OLD.source_ref IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.committee_agenda_items a JOIN public.committee_meetings m ON m.id = a.meeting_id
       WHERE a.source_kind = 'request' AND a.source_ref = OLD.source_ref AND a.id <> OLD.id AND m.status <> 'finalized') THEN
    UPDATE public.technology_requests SET committee_outcome = NULL, updated_at = now()
    WHERE id::text = OLD.source_ref AND committee_outcome = 'pending';
  END IF;
  RETURN OLD;
END $function$
;

CREATE OR REPLACE FUNCTION public.request_committee_finalize()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _a record; _req public.technology_requests; _act text; _label text; _label_ar text; _msg text; _actor uuid; _nm text;
BEGIN
  IF NEW.status <> 'finalized' OR OLD.status = 'finalized' THEN RETURN NEW; END IF;
  _actor := coalesce(NEW.finalized_by, auth.uid());
  FOR _a IN SELECT id, source_ref, outcome, rationale FROM public.committee_agenda_items
            WHERE meeting_id = NEW.id AND source_kind = 'request' AND outcome IS NOT NULL ORDER BY sort LOOP
    SELECT * INTO _req FROM public.technology_requests WHERE id::text = _a.source_ref FOR UPDATE;
    CONTINUE WHEN NOT FOUND OR _req.status NOT IN ('pending','needs_info');
    _act := CASE _a.outcome WHEN 'approved' THEN 'approved' WHEN 'rejected' THEN 'rejected'
                            WHEN 'changes_requested' THEN 'needs_info' ELSE 'committee_deferred' END;
    _label := CASE _a.outcome WHEN 'approved' THEN 'Approved' WHEN 'rejected' THEN 'Rejected'
                              WHEN 'changes_requested' THEN 'Needs info' ELSE 'Deferred' END;
    _label_ar := CASE _a.outcome WHEN 'approved' THEN 'تمت الموافقة' WHEN 'rejected' THEN 'مرفوض'
                                 WHEN 'changes_requested' THEN 'طُلبت تعديلات' ELSE 'مؤجل' END;
    _msg := 'Committee decision: ' || _label || coalesce(nullif(' — ' || btrim(coalesce(_a.rationale, '')), ' — '), '');
    UPDATE public.technology_requests SET
      committee_outcome = _a.outcome,
      status = CASE _a.outcome WHEN 'approved' THEN 'approved' WHEN 'rejected' THEN 'rejected'
                               WHEN 'changes_requested' THEN 'needs_info' ELSE status END,
      stage = CASE WHEN _a.outcome IN ('approved','rejected') THEN 'decided' ELSE stage END,
      decided_at = CASE WHEN _a.outcome IN ('approved','rejected') THEN now() ELSE decided_at END,
      stage_due_at = CASE WHEN _a.outcome IN ('approved','rejected') THEN NULL ELSE stage_due_at END,
      updated_at = now(),
      conversation = conversation || jsonb_build_array(jsonb_build_object('author','admin','userId',_actor,
        'action',_act,'source','committee','message',left(_msg, 5000),'date',now()))
    WHERE id = _req.id;
    IF _actor IS NOT NULL THEN
      INSERT INTO public.request_decisions(request_id, round, stage, action, actor_id, reason, details)
      VALUES (_req.id, _req.round, _req.stage, 'committee_outcome', _actor, left(_msg, 5000),
        jsonb_build_object('outcome', _a.outcome, 'meeting_id', NEW.id, 'agenda_item_id', _a.id));
    END IF;
    _nm := left(coalesce(_req.payload->>'name', 'request'), 120);
    PERFORM public.notify_request_owner(_req, 'request-committee:' || _a.id::text,
      'Committee decision on your request “' || _nm || '”: ' || _label,
      'قرار اللجنة بشأن طلبك “' || _nm || '”: ' || _label_ar);
  END LOOP;
  RETURN NEW;
END $function$
;

CREATE OR REPLACE FUNCTION public.request_decisions_immutable()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN RAISE EXCEPTION 'Decision records are immutable'; END $function$
;

CREATE OR REPLACE FUNCTION public.request_owner_eligible(_uid uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT _uid IS NOT NULL AND public.r11_may_inspect(_uid)
     AND public.is_not_suspended(_uid)
     AND EXISTS (SELECT 1 FROM public.user_roles r
                 WHERE r.user_id = _uid AND public.session_policy_ok(_uid, r.role))
$function$
;

CREATE OR REPLACE FUNCTION public.request_payload_check(_kind text, _item_id text, _payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE current_item jsonb; cats jsonb; k text; v jsonb; n int := 0;
BEGIN
 IF _kind IS NULL OR _kind NOT IN ('add','move','edit','remove') THEN RAISE EXCEPTION 'Invalid request type'; END IF;
 IF jsonb_typeof(_payload) IS DISTINCT FROM 'object' OR octet_length(_payload::text)>25000 THEN RAISE EXCEPTION 'Invalid request data'; END IF;
 IF coalesce(length(trim(_payload->>'requesterName')),0) NOT BETWEEN 1 AND 150 OR coalesce(length(trim(_payload->>'department')),0) NOT BETWEEN 1 AND 150 OR coalesce(length(trim(_payload->>'reason')),0) NOT BETWEEN 1 AND 5000 THEN RAISE EXCEPTION 'Required fields are missing or too long'; END IF;
 IF _kind IN ('add','move') THEN
  IF coalesce(length(trim(_payload->>'name')),0) NOT BETWEEN 1 AND 150 OR coalesce(length(trim(_payload->>'description')),0) NOT BETWEEN 1 AND 5000 OR coalesce(length(trim(_payload->>'opportunities')),0) NOT BETWEEN 1 AND 5000 THEN RAISE EXCEPTION 'Required fields are missing or too long'; END IF;
  IF coalesce(_payload->>'ring','') NOT IN ('adopt','trial','assess','hold') THEN RAISE EXCEPTION 'Invalid ring'; END IF;
 END IF;
 IF _kind='add' THEN
  SELECT value INTO cats FROM public.radar_config WHERE key='categories';
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(cats,'[]'::jsonb)) c WHERE c->>'id'=_payload->>'quadrant') THEN RAISE EXCEPTION 'Quadrant no longer exists'; END IF;
  RETURN _payload;
 END IF;
 SELECT data INTO current_item FROM public.radar_items WHERE id=_item_id;
 IF current_item IS NULL THEN RAISE EXCEPTION 'Technology not found'; END IF;
 IF _kind='move' AND current_item->>'ring'=_payload->>'ring' THEN RAISE EXCEPTION 'Choose a different ring'; END IF;
 IF _kind='edit' THEN
  IF jsonb_typeof(_payload->'changes') IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Describe at least one change'; END IF;
  FOR k, v IN SELECT * FROM jsonb_each(_payload->'changes') LOOP
   IF k NOT IN ('description','rationale','whenToUse','teamsUsing') OR jsonb_typeof(v)<>'string' OR length(trim(v#>>'{}')) NOT BETWEEN 1 AND 5000 THEN RAISE EXCEPTION 'Invalid change'; END IF;
   n := n + 1;
  END LOOP;
  IF n=0 THEN RAISE EXCEPTION 'Describe at least one change'; END IF;
 END IF;
 RETURN _payload || jsonb_build_object('fromRing',current_item->>'ring','name',current_item->>'name','quadrant',current_item->>'quadrant',
   'ring',CASE WHEN _kind='move' THEN _payload->>'ring' ELSE current_item->>'ring' END);
END $function$
;

CREATE OR REPLACE FUNCTION public.request_reply_authors(_request_id uuid)
 RETURNS TABLE(user_id uuid, display_name text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
 PERFORM public.feature_require_operation('requests');
  IF NOT public.can_access_request(auth.uid(), _request_id) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  RETURN QUERY
  SELECT u.id,
         COALESCE(NULLIF(u.raw_user_meta_data->>'full_name',''),
                  NULLIF(u.raw_user_meta_data->>'name',''),
                  NULLIF(u.raw_user_meta_data->>'display_name',''),
                  split_part(u.email::text,'@',1))::text
  FROM auth.users u
  WHERE u.id IN (
    SELECT DISTINCT (c->>'userId')::uuid
    FROM public.technology_requests t, jsonb_array_elements(t.conversation) c
    WHERE t.id = _request_id AND c->>'author' = 'admin'
      AND c->>'userId' ~* '^[0-9a-f-]{36}$'
  );
END $function$
;

CREATE OR REPLACE FUNCTION public.request_review_mark()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE req public.technology_requests; before_stage text; n integer;
BEGIN
 IF NEW.action <> 'comment' OR NEW.actor_id IS NULL THEN RETURN NEW; END IF;
 SELECT * INTO req FROM public.technology_requests WHERE id = NEW.request_id;
 IF NOT FOUND OR req.status NOT IN ('pending','needs_info') THEN RETURN NEW; END IF;
 IF NOT (public.is_active_admin(NEW.actor_id) OR (public.can_edit_items(NEW.actor_id) AND NEW.actor_id <> req.user_id)) THEN RETURN NEW; END IF;
 before_stage := public.request_track_stage(req);
 INSERT INTO public.request_review_marks(request_id, round) VALUES (req.id, req.round) ON CONFLICT DO NOTHING;
 GET DIAGNOSTICS n = ROW_COUNT;
 IF n = 1 AND before_stage = 'submitted' AND public.request_track_stage(req) = 'in_review' THEN
  PERFORM public.request_track_announce(req, 'in_review');
 END IF;
 RETURN NEW;
END $function$
;

CREATE OR REPLACE FUNCTION public.request_review_started(_ids uuid[])
 RETURNS TABLE(request_id uuid, round integer, started_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
 SELECT m.request_id, m.round, m.started_at FROM public.request_review_marks m
 JOIN public.technology_requests r ON r.id = m.request_id AND r.round = m.round
 WHERE auth.uid() IS NOT NULL AND m.request_id = ANY(coalesce(_ids,'{}')) AND cardinality(coalesce(_ids,'{}')) <= 500
  AND public.can_access_request(auth.uid(), m.request_id)
$function$
;

CREATE OR REPLACE FUNCTION public.request_sla_get()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE s public.request_tracking_settings;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
 IF NOT public.feature_allowed('request_sla', auth.uid()) THEN RETURN NULL; END IF;
 SELECT * INTO s FROM public.request_tracking_settings WHERE id;
 RETURN jsonb_build_object('submitted',s.sla_submitted,'inReview',s.sla_in_review,'committee',s.sla_committee,'dueSoon',s.due_soon_days,
  'holidays', coalesce((SELECT jsonb_agg(jsonb_build_object('day',to_char(h.day,'YYYY-MM-DD'),'name',h.name) ORDER BY h.day)
                        FROM public.public_holidays h), '[]'::jsonb));
END $function$
;

CREATE OR REPLACE FUNCTION public.request_sla_save(_submitted integer, _in_review integer, _committee integer, _due_soon integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE before_v text;
BEGIN
 IF auth.uid() IS NULL OR NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
 IF coalesce((SELECT (value->>'requireAdminMfa')::boolean FROM public.radar_config WHERE key='settings'),false) AND coalesce(auth.jwt()->>'aal','')<>'aal2' THEN RAISE EXCEPTION 'mfa_required' USING ERRCODE='42501'; END IF;
 IF NOT public.feature_allowed('request_sla', auth.uid()) THEN RAISE EXCEPTION 'feature_disabled' USING ERRCODE='42501'; END IF;
 IF _submitted IS NULL OR _submitted NOT BETWEEN 1 AND 60 OR _in_review IS NULL OR _in_review NOT BETWEEN 1 AND 60
    OR _committee IS NULL OR _committee NOT BETWEEN 1 AND 90 OR _due_soon IS NULL OR _due_soon NOT BETWEEN 0 AND 10 THEN
  RAISE EXCEPTION 'invalid_targets';
 END IF;
 SELECT sla_submitted||'/'||sla_in_review||'/'||sla_committee||'/'||due_soon_days INTO before_v FROM public.request_tracking_settings WHERE id;
 UPDATE public.request_tracking_settings SET sla_submitted=_submitted, sla_in_review=_in_review, sla_committee=_committee,
  due_soon_days=_due_soon, updated_at=now(), updated_by=auth.uid() WHERE id;
 PERFORM public.audit_record(auth.uid(),'request_sla.save','request_tracking_settings','success',
  'before '||coalesce(before_v,'?')||' after '||_submitted||'/'||_in_review||'/'||_committee||'/'||_due_soon);
 RETURN public.request_sla_get();
END $function$
;

CREATE OR REPLACE FUNCTION public.request_track_announce(_r technology_requests, _stage text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE nm text := left(coalesce(nullif(btrim(_r.payload->>'name'),''),'request'),120); occ integer; key text; en text; ar text;
BEGIN
 IF _stage = 'withdrawn' THEN RETURN; END IF;
 occ := (SELECT count(*) FROM jsonb_array_elements(coalesce(_r.conversation,'[]'::jsonb)) e WHERE e->>'action'='needs_info');
 key := 'request-track:'||_r.id::text||':'||_r.round||':'||_stage||':'||occ;
 en := CASE _stage
  WHEN 'submitted' THEN 'Request received: “'||nm||'”'
  WHEN 'in_review' THEN 'Your request “'||nm||'” is in review'
  WHEN 'committee' THEN 'Your request “'||nm||'” was sent to the committee'
  WHEN 'changes_requested' THEN 'Changes requested on your request “'||nm||'”'
  WHEN 'approved' THEN 'Your request “'||nm||'” was approved'
  WHEN 'rejected' THEN 'Your request “'||nm||'” was rejected'
  ELSE 'Your request “'||nm||'” was applied to the radar' END;
 ar := CASE _stage
  WHEN 'submitted' THEN 'تم استلام طلبك: “'||nm||'”'
  WHEN 'in_review' THEN 'طلبك “'||nm||'” قيد المراجعة'
  WHEN 'committee' THEN 'أُحيل طلبك “'||nm||'” إلى اللجنة'
  WHEN 'changes_requested' THEN 'طُلبت تعديلات على طلبك “'||nm||'”'
  WHEN 'approved' THEN 'تمت الموافقة على طلبك “'||nm||'”'
  WHEN 'rejected' THEN 'رُفض طلبك “'||nm||'”'
  ELSE 'طُبّق طلبك “'||nm||'” على الرادار' END;
 IF NOT (coalesce(_r.conversation->-1->>'source','') = 'committee' AND _stage IN ('approved','rejected','changes_requested')) THEN
  PERFORM public.notify_request_owner(_r, key, en, ar);
 END IF;
 PERFORM public.request_update_email_enqueue(_r, _stage||':'||_r.round||':'||occ, en);
END $function$
;

CREATE OR REPLACE FUNCTION public.request_track_notify()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE new_stage text := public.request_track_stage(NEW);
BEGIN
 IF TG_OP = 'UPDATE' AND public.request_track_stage(OLD) = new_stage THEN RETURN NEW; END IF;
 IF TG_OP = 'UPDATE' AND new_stage = 'in_review' AND auth.uid() IS NOT DISTINCT FROM NEW.user_id THEN RETURN NEW; END IF;
 PERFORM public.request_track_announce(NEW, new_stage);
 RETURN NEW;
END $function$
;

CREATE OR REPLACE FUNCTION public.request_track_stage(_r technology_requests)
 RETURNS text
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
 SELECT CASE
  WHEN _r.status='withdrawn' THEN 'withdrawn'
  WHEN _r.status='approved' AND _r.published_at IS NOT NULL THEN 'applied'
  WHEN _r.status='approved' THEN 'approved'
  WHEN _r.status='rejected' THEN 'rejected'
  WHEN _r.status='needs_info' THEN 'changes_requested'
  WHEN _r.committee_outcome IN ('pending','deferred') THEN 'committee'
  WHEN coalesce((SELECT e->>'message' FROM jsonb_array_elements(coalesce(_r.conversation,'[]'::jsonb)) WITH ORDINALITY x(e,n)
        WHERE e->>'author'='admin' OR coalesce(e->>'message','') LIKE 'Sent to committee%' ORDER BY n DESC LIMIT 1),'') LIKE 'Sent to committee%' THEN 'committee'
  WHEN EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(_r.conversation,'[]'::jsonb)) e WHERE e->>'author'='admin')
    OR EXISTS (SELECT 1 FROM public.request_review_marks m WHERE m.request_id=_r.id AND m.round=_r.round) THEN 'in_review'
  ELSE 'submitted' END
$function$
;

CREATE OR REPLACE FUNCTION public.request_update(_id uuid, _payload jsonb, _expected_revision integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE req public.technology_requests; np jsonb;
BEGIN
 PERFORM public.feature_require_operation('requests');
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 IF NOT public.request_owner_eligible(auth.uid()) THEN RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501'; END IF;
 SELECT * INTO req FROM public.technology_requests WHERE id=_id AND user_id=auth.uid() FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Request not found'; END IF;
 IF req.revision IS DISTINCT FROM _expected_revision THEN RAISE EXCEPTION 'This request was changed; reload and try again'; END IF;
 IF req.status NOT IN ('pending','needs_info') OR req.stage='decided' THEN RAISE EXCEPTION 'Only open requests can be edited'; END IF;
 np := public.request_payload_check(req.kind, req.item_id, _payload);
 UPDATE public.technology_requests SET payload=np, status='pending', updated_at=now(),
  conversation=conversation||jsonb_build_array(jsonb_build_object('author','requester','userId',auth.uid(),'action','edited','message','Request details updated','date',now())) WHERE id=req.id;
 INSERT INTO public.request_decisions(request_id,round,stage,action,actor_id,reason) VALUES(req.id,req.round,req.stage,'edit',auth.uid(),'Request details updated');
 RETURN jsonb_build_object('id',req.id,'status','pending');
END $function$
;

CREATE OR REPLACE FUNCTION public.request_update_email_claim(_limit integer DEFAULT 25)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE result jsonb;
BEGIN
 IF NOT public.feature_enabled('request_update_email') THEN RETURN '[]'::jsonb; END IF;
 IF NOT coalesce((SELECT email_delivery_released FROM public.request_tracking_settings WHERE id),false) THEN RETURN '[]'::jsonb; END IF;
 WITH picked AS (
  SELECT s.request_id, s.stage_key, s.user_id FROM public.request_update_email_sends s
  JOIN auth.users u ON u.id = s.user_id
  JOIN public.notification_preferences p ON p.user_id = s.user_id
  WHERE s.code IS NULL AND (s.claimed_at IS NULL OR s.claimed_at < now() - interval '15 minutes')
   AND p.request_email AND NOT coalesce(p.unsubscribed_all,false)
   AND (u.banned_until IS NULL OR u.banned_until <= now()) AND u.email IS NOT NULL
  ORDER BY s.created_at LIMIT greatest(1, least(coalesce(_limit,25),100))
  FOR UPDATE OF s SKIP LOCKED
 ), claimed AS (
  UPDATE public.request_update_email_sends s SET claimed_at = now()
  FROM picked WHERE s.request_id=picked.request_id AND s.stage_key=picked.stage_key AND s.user_id=picked.user_id
  RETURNING s.*
 )
 SELECT coalesce(jsonb_agg(jsonb_build_object('requestId',c.request_id,'stageKey',c.stage_key,'userId',c.user_id,
   'email',u.email,'title',c.title)), '[]'::jsonb) INTO result
 FROM claimed c JOIN auth.users u ON u.id=c.user_id;
 RETURN result;
END $function$
;

CREATE OR REPLACE FUNCTION public.request_update_email_enqueue(_r technology_requests, _stage_key text, _title text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
 IF NOT public.feature_enabled('request_update_email') THEN RETURN; END IF;
 IF NOT coalesce((SELECT email_delivery_released FROM public.request_tracking_settings WHERE id),false) THEN RETURN; END IF;
 IF NOT EXISTS (SELECT 1 FROM public.notification_preferences p WHERE p.user_id=_r.user_id AND p.request_email AND NOT coalesce(p.unsubscribed_all,false)) THEN RETURN; END IF;
 INSERT INTO public.request_update_email_sends(request_id,stage_key,user_id,title)
 VALUES (_r.id, _stage_key, _r.user_id, left(_title,300)) ON CONFLICT DO NOTHING;
END $function$
;

CREATE OR REPLACE FUNCTION public.request_withdraw(_id uuid, _reason text, _expected_revision integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE req public.technology_requests; why text := trim(coalesce(_reason,''));
BEGIN
 PERFORM public.feature_require_operation('requests');
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 IF length(why) NOT BETWEEN 1 AND 5000 THEN RAISE EXCEPTION 'A reason is required'; END IF;
 SELECT * INTO req FROM public.technology_requests WHERE id=_id AND user_id=auth.uid() FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Request not found'; END IF;
 IF req.revision IS DISTINCT FROM _expected_revision THEN RAISE EXCEPTION 'This request was changed; reload and try again'; END IF;
 IF req.status NOT IN ('pending','needs_info') OR req.stage='decided' THEN RAISE EXCEPTION 'Only open requests can be withdrawn'; END IF;
 UPDATE public.technology_requests SET status='withdrawn', stage='decided', decided_at=now(), stage_due_at=NULL, updated_at=now(),
  conversation=conversation||jsonb_build_array(jsonb_build_object('author','requester','userId',auth.uid(),'action','withdrawn','message',why,'date',now())) WHERE id=req.id;
 INSERT INTO public.request_decisions(request_id,round,stage,action,actor_id,reason) VALUES(req.id,req.round,req.stage,'withdraw',auth.uid(),why);
 RETURN jsonb_build_object('id',req.id,'status','withdrawn');
END $function$
;

CREATE OR REPLACE FUNCTION public.retention_prune(_dry_run boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  r jsonb := '{}'::jsonb;
  n bigint;
BEGIN
  -- Visitor activity: 90 days
  IF _dry_run THEN SELECT count(*) INTO n FROM radar_events WHERE created_at < now() - interval '90 days';
  ELSE DELETE FROM radar_events WHERE created_at < now() - interval '90 days'; GET DIAGNOSTICS n = ROW_COUNT; END IF;
  r := r || jsonb_build_object('visitor_activity', n);

  -- Temporary visitor fingerprints: 30 days
  IF _dry_run THEN SELECT count(*) INTO n FROM radar_event_visitors WHERE day < current_date - 30;
  ELSE DELETE FROM radar_event_visitors WHERE day < current_date - 30; GET DIAGNOSTICS n = ROW_COUNT; END IF;
  r := r || jsonb_build_object('visitor_fingerprints', n);

  -- Rate-limit records: 7 days
  -- Windows that recorded a blocked request (limited_count > 0) are security evidence and are kept.
  IF _dry_run THEN
    SELECT (SELECT count(*) FROM api_rate_limits WHERE window_start < now() - interval '7 days' AND limited_count = 0)
         + (SELECT count(*) FROM radar_event_limits WHERE window_start < now() - interval '7 days') INTO n;
  ELSE
    DELETE FROM api_rate_limits WHERE window_start < now() - interval '7 days' AND limited_count = 0; GET DIAGNOSTICS n = ROW_COUNT;
    WITH d AS (DELETE FROM radar_event_limits WHERE window_start < now() - interval '7 days' RETURNING 1)
      SELECT n + count(*) INTO n FROM d;
  END IF;
  r := r || jsonb_build_object('rate_limits', n);

  -- User notifications: 180 days (before the outbox, which they reference)
  IF _dry_run THEN SELECT count(*) INTO n FROM notifications WHERE created_at < now() - interval '180 days';
  ELSE DELETE FROM notifications WHERE created_at < now() - interval '180 days'; GET DIAGNOSTICS n = ROW_COUNT; END IF;
  r := r || jsonb_build_object('user_notifications', n);

  -- Notification queue: processed more than 90 days ago and no longer referenced
  IF _dry_run THEN
    SELECT count(*) INTO n FROM notification_outbox o
    WHERE o.processed_at < now() - interval '90 days'
      AND NOT EXISTS (SELECT 1 FROM notifications x WHERE x.outbox_id = o.id
                      AND x.created_at >= now() - interval '180 days');
  ELSE
    -- Same predicate as the dry run, so the preview counts exactly what this deletes.
    DELETE FROM notification_outbox o
    WHERE o.processed_at < now() - interval '90 days'
      AND NOT EXISTS (SELECT 1 FROM notifications x WHERE x.outbox_id = o.id
                      AND x.created_at >= now() - interval '180 days');
    GET DIAGNOSTICS n = ROW_COUNT;
  END IF;
  r := r || jsonb_build_object('notification_queue', n);

  -- AI usage: 12 months
  IF _dry_run THEN SELECT count(*) INTO n FROM ai_usage WHERE started_at < now() - interval '12 months';
  ELSE DELETE FROM ai_usage WHERE started_at < now() - interval '12 months'; GET DIAGNOSTICS n = ROW_COUNT; END IF;
  r := r || jsonb_build_object('ai_usage', n);

  -- Assistant question logs: 90 days
  IF _dry_run THEN SELECT count(*) INTO n FROM assistant_logs WHERE created_at < now() - interval '90 days';
  ELSE DELETE FROM assistant_logs WHERE created_at < now() - interval '90 days'; GET DIAGNOSTICS n = ROW_COUNT; END IF;
  r := r || jsonb_build_object('assistant_logs', n);

  -- Technology page feedback: 12 months
  IF _dry_run THEN SELECT count(*) INTO n FROM tech_feedback WHERE created_at < now() - interval '12 months';
  ELSE DELETE FROM tech_feedback WHERE created_at < now() - interval '12 months'; GET DIAGNOSTICS n = ROW_COUNT; END IF;
  r := r || jsonb_build_object('tech_feedback', n);

  -- Zero-result searches: 90 days (same period as visitor activity)
  IF _dry_run THEN SELECT count(*) INTO n FROM radar_search_misses WHERE day < current_date - 90;
  ELSE DELETE FROM radar_search_misses WHERE day < current_date - 90; GET DIAGNOSTICS n = ROW_COUNT; END IF;
  r := r || jsonb_build_object('unmet_searches', n);

  -- Radar backups: keep the newest 20
  IF _dry_run THEN
    SELECT count(*) INTO n FROM (SELECT id FROM radar_snapshots ORDER BY created_at DESC OFFSET 20) s;
  ELSE
    DELETE FROM radar_snapshots WHERE id IN (SELECT id FROM radar_snapshots ORDER BY created_at DESC OFFSET 20);
    GET DIAGNOSTICS n = ROW_COUNT;
  END IF;
  r := r || jsonb_build_object('radar_backups', n);

  RETURN r || jsonb_build_object('dry_run', _dry_run);
END $function$
;

CREATE OR REPLACE FUNCTION public.review_complete(_item text, _note text)
 RETURNS date
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE r text; crit text; days integer; old_d date; nxt date;
BEGIN
 PERFORM public.feature_require_operation('reviews');
 SELECT data->>'ring' INTO r FROM public.radar_items WHERE id=_item FOR UPDATE;
 IF r IS NULL THEN RAISE EXCEPTION 'unknown technology'; END IF;
 IF NOT public.technology_metadata_allowed(auth.uid(),_item,(SELECT data->>'quadrant' FROM public.radar_items WHERE id=_item)) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
 INSERT INTO public.technology_stewardship(item_id,updated_by) VALUES(_item,auth.uid()) ON CONFLICT DO NOTHING;
 SELECT criticality,next_review INTO crit,old_d FROM public.technology_stewardship WHERE item_id=_item FOR UPDATE;
 SELECT cycle_days INTO days FROM public.review_cycle_policy WHERE ring=r AND criticality=crit;
 IF days IS NULL THEN SELECT cycle_days INTO days FROM public.review_cycle_policy WHERE ring=r AND criticality='normal'; END IF;
 days:=coalesce(days,CASE WHEN r='assess' THEN 90 ELSE 180 END);
 IF crit='critical' THEN days:=least(days,90); END IF;
 nxt:=least(current_date+days,(current_date+interval '6 months')::date);
 INSERT INTO public.technology_review_receipts(item_id,actor,completed_on,transaction_id) VALUES(_item,auth.uid(),current_date,txid_current());
 UPDATE public.technology_stewardship SET last_reviewed=current_date,next_review=nxt,revision=revision+1,updated_at=now(),updated_by=auth.uid() WHERE item_id=_item;
 INSERT INTO public.review_events(item_id,kind,old_date,new_date,reason,actor) VALUES(_item,'reviewed',old_d,nxt,coalesce(_note,''),auth.uid());
 RETURN nxt;
END $function$
;

CREATE OR REPLACE FUNCTION public.review_cycle_set(_ring text, _criticality text, _days integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
 PERFORM public.feature_require_operation('reviews');
  IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'admin only' USING ERRCODE = '42501'; END IF;
  INSERT INTO public.review_cycle_policy(ring, criticality, cycle_days, updated_by)
  VALUES (_ring, _criticality, _days, auth.uid())
  ON CONFLICT (ring, criticality) DO UPDATE SET cycle_days = excluded.cycle_days, updated_at = now(), updated_by = auth.uid();
END $function$
;

CREATE OR REPLACE FUNCTION public.review_date_from_assessment()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
 -- An unscheduled new assessment has no date to propose; an explicit update can clear it.
 IF TG_OP='INSERT' AND NEW.next_review_date IS NULL THEN RETURN NEW; END IF;
 IF TG_OP='UPDATE' AND NEW.next_review_date IS NOT DISTINCT FROM OLD.next_review_date THEN RETURN NEW; END IF;
 UPDATE public.radar_items SET data=CASE WHEN NEW.next_review_date IS NULL THEN data-'nextReviewDate'
   ELSE jsonb_set(data,'{nextReviewDate}',to_jsonb(NEW.next_review_date::text)) END,updated_at=now()
 WHERE id=NEW.item_id AND nullif(data->>'nextReviewDate','') IS DISTINCT FROM NEW.next_review_date::text;
 RETURN NEW;
END $function$
;

CREATE OR REPLACE FUNCTION public.review_date_from_item()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE due date:=nullif(NEW.data->>'nextReviewDate','')::date;
BEGIN
 IF TG_OP='UPDATE' AND NEW.data->>'nextReviewDate' IS NOT DISTINCT FROM OLD.data->>'nextReviewDate' THEN RETURN NEW; END IF;
 INSERT INTO public.technology_stewardship(item_id,next_review) VALUES(NEW.id,due)
 ON CONFLICT(item_id) DO UPDATE SET next_review=excluded.next_review,revision=technology_stewardship.revision+1,updated_at=now()
 WHERE technology_stewardship.next_review IS DISTINCT FROM excluded.next_review;
 RETURN NEW;
END $function$
;

CREATE OR REPLACE FUNCTION public.review_date_from_stewardship()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE stored text;
BEGIN
 SELECT nullif(data->>'nextReviewDate','') INTO stored FROM public.radar_items WHERE id=NEW.item_id FOR UPDATE;
 -- A metadata-only first save must not erase the already scheduled technology review.
 IF TG_WHEN='BEFORE' THEN
   IF TG_OP='INSERT' AND NEW.next_review IS NULL THEN NEW.next_review:=stored::date; END IF;
   RETURN NEW;
 END IF;
 IF TG_OP='UPDATE' AND NEW.next_review IS NOT DISTINCT FROM OLD.next_review THEN RETURN NEW; END IF;
 IF stored IS DISTINCT FROM NEW.next_review::text THEN
   UPDATE public.radar_items SET data=CASE WHEN NEW.next_review IS NULL THEN data-'nextReviewDate'
     ELSE jsonb_set(data,'{nextReviewDate}',to_jsonb(NEW.next_review::text)) END,updated_at=now()
   WHERE id=NEW.item_id;
 END IF;
 RETURN NEW;
END $function$
;

CREATE OR REPLACE FUNCTION public.review_events_append_only()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN RAISE EXCEPTION 'review_events is append-only'; END $function$
;

CREATE OR REPLACE FUNCTION public.review_extend(_item text, _new date, _reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE old_d date;
BEGIN
 PERFORM public.feature_require_operation('reviews');
  IF NOT public.technology_metadata_allowed(auth.uid(),_item,(SELECT data->>'quadrant' FROM public.radar_items WHERE id=_item)) THEN RAISE EXCEPTION 'editors only' USING ERRCODE = '42501'; END IF;
  IF length(trim(coalesce(_reason,''))) < 5 THEN RAISE EXCEPTION 'a documented reason is required'; END IF;
  IF _new IS NULL OR _new <= current_date THEN RAISE EXCEPTION 'new date must be in the future'; END IF;
  SELECT next_review INTO old_d FROM public.technology_stewardship WHERE item_id = _item FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'set an owner and review date first'; END IF;
  UPDATE public.technology_stewardship SET next_review = _new, revision = revision + 1, updated_at = now(), updated_by = auth.uid() WHERE item_id = _item;
  INSERT INTO public.review_events(item_id, kind, old_date, new_date, reason, actor) VALUES (_item, 'extend', old_d, _new, _reason, auth.uid());
END $function$
;

CREATE OR REPLACE FUNCTION public.review_notify_overdue()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE s record; oid bigint; n integer := 0; nm text; nm_ar text; k text;
BEGIN
 PERFORM public.feature_require_operation('reviews');
  IF NOT public.can_edit_items(auth.uid()) THEN RAISE EXCEPTION 'editors only' USING ERRCODE = '42501'; END IF;
  FOR s IN SELECT t.* FROM public.technology_stewardship t WHERE t.next_review < current_date AND t.owner_user_id IS NOT NULL LOOP
    SELECT coalesce(data->>'name', s.item_id), coalesce(nullif(data->>'nameAr',''), data->>'name', s.item_id) INTO nm, nm_ar FROM public.radar_items_public WHERE id = s.item_id;
    k := 'review:' || s.item_id || ':' || s.next_review::text;
    INSERT INTO public.notification_outbox(event_key, kind, item_id, payload, processed_at) VALUES (k, 'review', s.item_id, '{}'::jsonb, now())
      ON CONFLICT (event_key) DO NOTHING RETURNING id INTO oid;
    IF oid IS NULL THEN SELECT id INTO oid FROM public.notification_outbox WHERE event_key = k; END IF;
    INSERT INTO public.notifications(user_id, outbox_id, dedupe_key, kind, item_id, title_en, title_ar)
    VALUES (s.owner_user_id, oid, k, 'review', s.item_id, 'Review overdue: ' || coalesce(nm, s.item_id), 'مراجعة متأخرة: ' || coalesce(nm_ar, s.item_id))
    ON CONFLICT (user_id, dedupe_key) DO NOTHING;
    IF FOUND THEN n := n + 1;
      INSERT INTO public.review_events(item_id, kind, new_date, actor) VALUES (s.item_id, 'notified', s.next_review, auth.uid());
    END IF;
  END LOOP;
  RETURN n;
END $function$
;

CREATE OR REPLACE FUNCTION public.review_technology_request(_id uuid, _decision text, _note text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE rev integer;
BEGIN
 IF _decision='approved' THEN RAISE EXCEPTION 'Approval now goes through the governance committee'; END IF;
 IF _decision NOT IN ('rejected','needs_info') OR _decision IS NULL THEN RAISE EXCEPTION 'Invalid decision'; END IF;
 SELECT revision INTO rev FROM public.technology_requests WHERE id=_id;
 PERFORM public.request_act(_id, CASE WHEN _decision='rejected' THEN 'reject' ELSE 'needs_info' END, _note, rev);
END $function$
;

CREATE OR REPLACE FUNCTION public.revoke_user_sessions(_user_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare n integer;
begin
  delete from auth.sessions where user_id = _user_id;
  get diagnostics n = row_count;
  return n;
end $function$
;

CREATE OR REPLACE FUNCTION public.ring_rank(_ring text)
 RETURNS integer
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT array_position(ARRAY['adopt','trial','assess','hold'], _ring) $function$
;

CREATE OR REPLACE FUNCTION public.sanitize_radar_item(_data jsonb)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', case when jsonb_typeof(_data->'id') = 'string' then _data->'id' end,
    'name', case when jsonb_typeof(_data->'name') = 'string' then _data->'name' end,
    'nameAr', case when jsonb_typeof(_data->'nameAr') = 'string' then _data->'nameAr' end,
    'quadrant', case when jsonb_typeof(_data->'quadrant') = 'string' then _data->'quadrant' end,
    'ring', case when _data->>'ring' in ('adopt','trial','assess','hold') then _data->'ring' end,
    'status', case when _data->>'status' in ('new','moved-in','moved-out','no-change') then _data->'status' end,
    'badge', case when jsonb_typeof(_data->'badge') = 'string' then _data->'badge' end,
    'badgeAr', case when jsonb_typeof(_data->'badgeAr') = 'string' then _data->'badgeAr' end,
    'description', case when jsonb_typeof(_data->'description') = 'string' then _data->'description' end,
    'descriptionAr', case when jsonb_typeof(_data->'descriptionAr') = 'string' then _data->'descriptionAr' end,
    'rationale', case when jsonb_typeof(_data->'rationale') = 'string' then _data->'rationale' end,
    'rationaleAr', case when jsonb_typeof(_data->'rationaleAr') = 'string' then _data->'rationaleAr' end,
    'recommendedAlternative', case when jsonb_typeof(_data->'recommendedAlternative') = 'string' then _data->'recommendedAlternative' end,
    'whenToUse', case when jsonb_typeof(_data->'whenToUse') = 'string' then _data->'whenToUse' end,
    'whenNotToUse', case when jsonb_typeof(_data->'whenNotToUse') = 'string' then _data->'whenNotToUse' end,
    'license', case when jsonb_typeof(_data->'license') = 'string' then _data->'license' end,
    'documentationUrl', case when _data->>'documentationUrl' ~ '^https://' then _data->'documentationUrl' end,
    'pos', case when jsonb_typeof(_data->'pos'->'x') = 'number' and jsonb_typeof(_data->'pos'->'y') = 'number'
                then jsonb_build_object('x', _data->'pos'->'x', 'y', _data->'pos'->'y') end,
    'tags', coalesce((select jsonb_agg(t) from jsonb_array_elements(
              case when jsonb_typeof(_data->'tags') = 'array' then _data->'tags' else '[]'::jsonb end) t
              where jsonb_typeof(t) = 'string'), '[]'::jsonb),
    'history', coalesce((select jsonb_agg(jsonb_build_object('date', h->>'date', 'ring', h->>'ring'))
              from jsonb_array_elements(case when jsonb_typeof(_data->'history') = 'array' then _data->'history' else '[]'::jsonb end) h
              where jsonb_typeof(h) = 'object'), '[]'::jsonb)
  ))
$function$
;

CREATE OR REPLACE FUNCTION public.saved_views_audit()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF (TG_OP = 'DELETE' AND OLD.shared) OR (TG_OP <> 'DELETE' AND (NEW.shared OR (TG_OP = 'UPDATE' AND OLD.shared))) THEN
    INSERT INTO public.admin_activity(user_id, action, target, details, source, outcome, trusted)
    VALUES (auth.uid(), 'shared_view.' || lower(TG_OP), COALESCE(NEW.name, OLD.name), COALESCE(NEW.team, OLD.team), 'database', 'success', true);
  END IF;
  RETURN COALESCE(NEW, OLD);
END $function$
;

CREATE OR REPLACE FUNCTION public.saved_views_touch()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN NEW.updated_at := now(); NEW.owner_id := OLD.owner_id; RETURN NEW; END $function$
;

CREATE OR REPLACE FUNCTION public.search_query_normalize(_q text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE
 SET search_path TO 'public', 'pg_temp'
AS $function$
 SELECT nullif(btrim(left(btrim(regexp_replace(translate(regexp_replace(lower(coalesce(_q,'')),
 '[\u064B-\u065F\u0670\u0640]','','g'),'أإآٱىةؤئ','اااايهوي'),'\s+',' ','g')),120)),'')
$function$
;

CREATE OR REPLACE FUNCTION public.search_query_storable(_q text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE
 SET search_path TO 'public', 'pg_temp'
AS $function$
 SELECT _q IS NOT NULL AND length(_q) BETWEEN 2 AND 120 AND _q !~ '@' AND _q !~ '[0-9٠-٩]{6,}'
$function$
;

CREATE OR REPLACE FUNCTION public.security_access()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT auth.uid() IS NOT NULL AND public.feature_allowed('security_audit', auth.uid())
    AND public.security_is_viewer(auth.uid())
$function$
;

CREATE OR REPLACE FUNCTION public.security_compliance_overview()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE r jsonb;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  SELECT jsonb_build_object(
    'admins', (SELECT count(*) FROM user_roles WHERE role='admin'),
    'admins_active', (SELECT count(*) FROM user_roles WHERE role='admin' AND public.is_not_suspended(user_id)),
    'admins_without_mfa', (SELECT count(*) FROM user_roles ur WHERE ur.role='admin' AND NOT EXISTS
        (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = ur.user_id AND f.status = 'verified')),
    'editors', (SELECT count(*) FROM user_roles WHERE role='editor'),
    'viewers', (SELECT count(*) FROM user_roles WHERE role='viewer'),
    'suspended', (SELECT count(*) FROM auth.users WHERE banned_until > now()),
    'tables_without_rls', (SELECT coalesce(jsonb_agg(c.relname ORDER BY c.relname),'[]') FROM pg_class c
        WHERE c.relnamespace='public'::regnamespace AND c.relkind='r' AND NOT c.relrowsecurity),
    'anon_writable_tables', (SELECT coalesce(jsonb_agg(c.relname ORDER BY c.relname),'[]') FROM pg_class c
        WHERE c.relnamespace='public'::regnamespace AND c.relkind='r'
          AND (has_table_privilege('anon', c.oid, 'INSERT') OR has_table_privilege('anon', c.oid, 'UPDATE')
               OR has_table_privilege('anon', c.oid, 'DELETE'))),
    'anon_executable_definer_functions', (SELECT count(*) FROM pg_proc p
        WHERE p.pronamespace='public'::regnamespace AND p.prosecdef AND has_function_privilege('anon', p.oid, 'EXECUTE')),
    'approved_only', (SELECT coalesce(bool_or(approved_only), false) FROM radar_publish_policy),
    'public_adr_leaks', (SELECT count(*) FROM radar_items_public WHERE data ? 'adrUrl'),
    'unreviewed_sensitive_changes', (SELECT count(*) FROM public.admin_change_queue('pending', 200)),
    'untrusted_admin_events_7d', (SELECT count(*) FROM admin_activity WHERE NOT coalesce(trusted, true) AND created_at > now() - interval '7 days')
  ) INTO r;
  RETURN r;
END $function$
;

CREATE OR REPLACE FUNCTION public.security_event_record(_category text, _severity text, _action text, _resource text, _request_id text, _user uuid, _ip_hash text, _trust text, _details text, _source text DEFAULT 'server'::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _id uuid;
BEGIN
  INSERT INTO public.security_events(category, severity, action, resource, request_id, user_id,
    ip_hash, source, trust, details)
  VALUES (_category, _severity, left(coalesce(nullif(btrim(_action), ''), 'event'), 80),
    left(coalesce(_resource, ''), 200),
    CASE WHEN _request_id ~ '^[A-Za-z0-9._:-]{1,100}$' THEN _request_id END,
    _user,
    CASE WHEN _ip_hash ~ '^[0-9a-f]{16}$' THEN _ip_hash END,
    left(coalesce(nullif(btrim(_source), ''), 'server'), 40), _trust,
    left(regexp_replace(coalesce(_details, ''),
      '(bearer\s+)?(rk_|sb_secret_|sb_publishable_|sk-|gsk_|eyJ)[A-Za-z0-9._-]{6,}', '[redacted]', 'gi'), 500))
  RETURNING id INTO _id;
  RETURN _id;
END $function$
;

CREATE OR REPLACE FUNCTION public.security_event_source(_from timestamp with time zone, _to timestamp with time zone)
 RETURNS TABLE(event_id text, occurred_at timestamp with time zone, category text, severity text, action text, resource text, request_id text, user_id uuid, actor_email text, ip_hash text, source text, trust text, details text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _auth_rows bigint := 0;
BEGIN
  RETURN QUERY
  SELECT 'se:' || e.id::text, e.occurred_at, e.category, e.severity, e.action, e.resource,
    e.request_id, e.user_id, u.email::text, e.ip_hash, e.source, e.trust, e.details
  FROM public.security_events e LEFT JOIN auth.users u ON u.id = e.user_id
  WHERE e.occurred_at >= _from AND e.occurred_at < _to;

  RETURN QUERY
  SELECT 'aa:' || a.id::text, a.created_at,
    CASE
      WHEN a.action = 'admin.denied' THEN 'unauthorized'
      WHEN a.action = 'auth.recovery_alert' THEN 'suspicious'
      WHEN a.outcome = 'denied' THEN 'permission_denied'
      ELSE 'admin_change' END,
    CASE
      WHEN a.action IN ('admin.denied', 'auth.recovery_alert') THEN 'high'
      WHEN a.action ~ '^(role_|demote|suspend|security\.viewer)' THEN 'high'
      ELSE 'medium' END,
    a.action, coalesce(a.target, ''), a.request_id, a.user_id, a.email, NULL::text,
    'admin_activity'::text, CASE WHEN a.trusted THEN 'server' ELSE 'client_reported' END,
    coalesce(left(a.details, 300), '')
  FROM public.admin_activity a
  WHERE a.created_at >= _from AND a.created_at < _to
    AND (a.outcome = 'denied'
      OR a.action IN ('admin.denied', 'auth.recovery_alert', 'auth.recovery_signin', 'feature.toggle',
                      'editor_quadrants_set', 'demote', 'suspend')
      OR a.action ~ '^(role_|governance\.|committee\.manager_|security\.viewer_|ai\.block|ai\.release)');

  RETURN QUERY
  SELECT 'rl:' || md5(r.client_hash || '|' || r.endpoint || '|' || r.window_start::text),
    r.window_start, 'rate_limit'::text,
    CASE WHEN r.limited_count >= 100 THEN 'high' WHEN r.limited_count >= 10 THEN 'medium' ELSE 'low' END,
    'rate_limited'::text, r.endpoint, NULL::text, NULL::uuid, NULL::text, left(r.client_hash, 16),
    'api_rate_limits'::text, 'server'::text,
    r.limited_count::text || ' of ' || r.request_count::text || ' requests refused'
  FROM public.api_rate_limits r
  WHERE r.limited_count > 0 AND r.window_start >= _from AND r.window_start < _to;

  RETURN QUERY
  SELECT 'ai:' || s.id::text, s.occurred_at, 'ai_security'::text,
    CASE WHEN s.confidence = 'high' THEN 'high' ELSE 'low' END,
    left(s.code, 80), 'ai'::text, NULL::text, s.user_id, u.email::text, NULL::text,
    'ai_security_events'::text, 'server'::text, 'confidence ' || s.confidence
  FROM public.ai_security_events s LEFT JOIN auth.users u ON u.id = s.user_id
  WHERE s.occurred_at >= _from AND s.occurred_at < _to;

  BEGIN
    RETURN QUERY
    SELECT 'au:' || l.id::text, l.created_at, 'auth'::text,
      CASE WHEN l.payload->>'action' IN ('user_deleted', 'token_revoked', 'user_repeated_signup')
        THEN 'medium' ELSE 'info' END,
      left(l.payload->>'action', 80), 'auth'::text, NULL::text,
      CASE WHEN (l.payload->>'actor_id') ~ '^[0-9a-f-]{36}$' THEN (l.payload->>'actor_id')::uuid END,
      left(l.payload->>'actor_username', 254), NULL::text, 'auth_audit'::text, 'server'::text, ''::text
    FROM auth.audit_log_entries l
    WHERE l.created_at >= _from AND l.created_at < _to
      AND l.payload->>'action' IN ('login', 'logout', 'user_signedup', 'user_deleted', 'token_revoked',
        'user_recovery_requested', 'user_repeated_signup', 'user_updated_password', 'user_modified');
    GET DIAGNOSTICS _auth_rows = ROW_COUNT;
  EXCEPTION WHEN insufficient_privilege OR undefined_table OR undefined_column THEN _auth_rows := -1;
  END;
  IF _auth_rows = -1 THEN
    RETURN QUERY
    SELECT 'ls:' || u.id::text, u.last_sign_in_at, 'auth'::text, 'info'::text, 'last_sign_in'::text,
      'auth'::text, NULL::text, u.id, u.email::text, NULL::text, 'auth_users'::text,
      'derived'::text, 'latest sign-in only'::text
    FROM auth.users u
    WHERE u.last_sign_in_at >= _from AND u.last_sign_in_at < _to;
  END IF;
END $function$
;

CREATE OR REPLACE FUNCTION public.security_events_immutable()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF TG_TABLE_NAME = 'security_events' AND TG_OP = 'DELETE'
     AND current_setting('app.security_prune', true) = 'on'
     AND OLD.occurred_at < now() - interval '180 days'
     AND EXISTS (SELECT 1 FROM public.security_events_archive a WHERE a.id = OLD.id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'security events are append-only' USING ERRCODE = '42501';
END $function$
;

CREATE OR REPLACE FUNCTION public.security_events_prune(_dry_run boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  _cutoff timestamptz := now() - interval '180 days';
  _eligible bigint;
  _archived bigint := 0;
  _deleted bigint := 0;
BEGIN
  SELECT count(*) INTO _eligible FROM public.security_events WHERE occurred_at < _cutoff;
  IF coalesce(_dry_run, true) THEN
    RETURN jsonb_build_object('dryRun', true, 'cutoff', _cutoff, 'eligible', _eligible,
      'archived', 0, 'deleted', 0);
  END IF;
  INSERT INTO public.security_events_archive(id, occurred_at, category, severity, action, resource,
    request_id, user_id, ip_hash, source, trust, details)
  SELECT id, occurred_at, category, severity, action, resource, request_id, user_id, ip_hash,
    source, trust, details
  FROM public.security_events WHERE occurred_at < _cutoff
  ON CONFLICT (id) DO NOTHING;
  GET DIAGNOSTICS _archived = ROW_COUNT;
  PERFORM set_config('app.security_prune', 'on', true);
  DELETE FROM public.security_events e WHERE e.occurred_at < _cutoff
    AND EXISTS (SELECT 1 FROM public.security_events_archive a WHERE a.id = e.id);
  GET DIAGNOSTICS _deleted = ROW_COUNT;
  PERFORM set_config('app.security_prune', 'off', true);
  RETURN jsonb_build_object('dryRun', false, 'cutoff', _cutoff, 'eligible', _eligible,
    'archived', _archived, 'deleted', _deleted);
END $function$
;

CREATE OR REPLACE FUNCTION public.security_events_search(_from timestamp with time zone DEFAULT NULL::timestamp with time zone, _to timestamp with time zone DEFAULT NULL::timestamp with time zone, _categories text[] DEFAULT NULL::text[], _severities text[] DEFAULT NULL::text[], _user uuid DEFAULT NULL::uuid, _resource text DEFAULT NULL::text, _q text DEFAULT NULL::text, _event_id text DEFAULT NULL::text, _limit integer DEFAULT 50, _offset integer DEFAULT 0)
 RETURNS TABLE(event_id text, occurred_at timestamp with time zone, category text, severity text, action text, resource text, request_id text, user_id uuid, actor text, ip_hash text, source text, trust text, details text, total bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  _admin boolean := public.security_require();
  _t timestamptz := least(coalesce(_to, now() + interval '1 minute'), now() + interval '1 day');
  _f timestamptz := greatest(coalesce(_from, _t - interval '30 days'), _t - interval '366 days');
  _lim integer := least(greatest(coalesce(_limit, 50), 1), 100);
  _off integer := least(greatest(coalesce(_offset, 0), 0), 10000);
  _qq text := nullif(left(btrim(coalesce(_q, '')), 100), '');
  _res text := nullif(left(btrim(coalesce(_resource, '')), 200), '');
BEGIN
  RETURN QUERY
  WITH s AS (
    SELECT x.* FROM public.security_event_source(_f, _t) x
    WHERE (_categories IS NULL OR cardinality(_categories) = 0 OR x.category = ANY(_categories))
      AND (_severities IS NULL OR cardinality(_severities) = 0 OR x.severity = ANY(_severities))
      AND (_user IS NULL OR x.user_id = _user)
      AND (_res IS NULL OR x.resource ILIKE '%' || replace(replace(replace(_res, '\', '\\'), '%', '\%'), '_', '\_') || '%')
      AND (_event_id IS NULL OR x.event_id = left(_event_id, 120))
      AND (_qq IS NULL OR concat_ws(' ', x.action, x.resource, x.details, x.request_id, x.category,
            CASE WHEN _admin THEN x.actor_email END)
          ILIKE '%' || replace(replace(replace(_qq, '\', '\\'), '%', '\%'), '_', '\_') || '%')
  )
  SELECT s.event_id, s.occurred_at, s.category, s.severity, s.action, s.resource, s.request_id,
    s.user_id, CASE WHEN _admin THEN s.actor_email ELSE public.security_mask_email(s.actor_email) END,
    s.ip_hash, s.source, s.trust, s.details, count(*) OVER ()
  FROM s ORDER BY s.occurred_at DESC, s.event_id LIMIT _lim OFFSET _off;
END $function$
;

CREATE OR REPLACE FUNCTION public.security_is_viewer(_uid uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT _uid IS NOT NULL AND (public.is_active_admin(_uid) OR EXISTS (
    SELECT 1 FROM public.security_viewers v JOIN auth.users u ON u.id = v.user_id
    WHERE v.user_id = _uid AND (u.banned_until IS NULL OR u.banned_until <= now())))
$function$
;

CREATE OR REPLACE FUNCTION public.security_mask_email(_email text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT CASE WHEN _email IS NULL OR _email = '' THEN NULL
    WHEN position('@' IN _email) < 2 THEN '***'
    ELSE left(_email, 1) || '***@' || split_part(_email, '@', 2) END
$function$
;

CREATE OR REPLACE FUNCTION public.security_require()
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  PERFORM public.feature_require('security_audit', auth.uid());
  IF NOT public.security_is_viewer(auth.uid()) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  RETURN public.is_active_admin(auth.uid());
END $function$
;

CREATE OR REPLACE FUNCTION public.security_setting_keys()
 RETURNS text[]
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT ARRAY['ssoEnabled','ssoDomain','allowedDomains','ssoEnforced','requireAdminMfa','signupMode']
$function$
;

CREATE OR REPLACE FUNCTION public.security_settings_actor(_reason text)
 RETURNS uuid
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE uid uuid := auth.uid();
BEGIN
  IF uid IS NULL OR NOT public.is_active_admin(uid) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  IF coalesce((SELECT (value->>'requireAdminMfa')::boolean FROM public.radar_config WHERE key = 'settings'), false)
     AND coalesce(auth.jwt()->>'aal', '') <> 'aal2' THEN RAISE EXCEPTION 'mfa_required' USING ERRCODE = '42501'; END IF;
  IF length(btrim(coalesce(_reason, ''))) < 5 THEN RAISE EXCEPTION 'reason_required' USING ERRCODE = '22023'; END IF;
  RETURN uid;
END $function$
;

CREATE OR REPLACE FUNCTION public.security_settings_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF NEW.key = 'settings' THEN
    -- Database-issued version; clients read it back from the returned row.
    NEW.updated_at := clock_timestamp();
    IF public.security_settings_projection(NEW.value)
       IS DISTINCT FROM public.security_settings_projection(CASE WHEN TG_OP = 'UPDATE' THEN OLD.value ELSE '{}'::jsonb END)
       AND (current_setting('app.security_settings', true) IS DISTINCT FROM 'on'
            OR current_user IN ('authenticated', 'anon')) THEN
      RAISE EXCEPTION 'security_settings_protected' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END $function$
;

CREATE OR REPLACE FUNCTION public.security_settings_pending()
 RETURNS TABLE(id uuid, mine boolean, changes jsonb, reason text, status text, base_version timestamp with time zone, expires_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE uid uuid := auth.uid();
BEGIN
  IF uid IS NULL OR NOT public.is_active_admin(uid) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  RETURN QUERY SELECT r.id, r.requested_by = uid, r.changes, r.reason, r.status, r.base_version, r.expires_at
    FROM public.security_setting_reviews r
   WHERE r.expires_at > now()
     AND (r.status = 'pending' OR (r.status = 'approved' AND r.requested_by = uid))
   ORDER BY r.created_at;
END $function$
;

CREATE OR REPLACE FUNCTION public.security_settings_projection(_v jsonb)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT coalesce(jsonb_object_agg(k, _v->k) FILTER (WHERE _v ? k), '{}'::jsonb)
  FROM unnest(public.security_setting_keys()) k
$function$
;

CREATE OR REPLACE FUNCTION public.security_settings_request(_changes jsonb, _reason text, _expected timestamp with time zone)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE uid uuid := public.security_settings_actor(_reason); id uuid;
BEGIN
  PERFORM public.security_settings_validate(_changes);
  IF _expected IS NULL THEN RAISE EXCEPTION 'version_conflict' USING ERRCODE = '40001'; END IF;
  INSERT INTO public.security_setting_reviews(requested_by, changes, reason, base_version)
  VALUES (uid, _changes, btrim(_reason), _expected) RETURNING security_setting_reviews.id INTO id;
  RETURN id;
END $function$
;

CREATE OR REPLACE FUNCTION public.security_settings_restore_preserve()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE src text := coalesce(current_setting('radar.source', true), ''); k text; cur jsonb;
BEGIN
  IF NEW.key = 'settings' AND current_user NOT IN ('authenticated', 'anon')
     AND (src LIKE 'restore%' OR src = 'import')
     AND current_setting('app.security_settings', true) IS DISTINCT FROM 'on' THEN
    cur := CASE WHEN TG_OP = 'UPDATE' THEN OLD.value ELSE '{}'::jsonb END;
    IF jsonb_typeof(NEW.value) = 'object' THEN
      FOREACH k IN ARRAY public.security_setting_keys() LOOP
        NEW.value := CASE WHEN cur ? k THEN jsonb_set(NEW.value, ARRAY[k], cur->k) ELSE NEW.value - k END;
      END LOOP;
    END IF;
  END IF;
  RETURN NEW;
END $function$
;

CREATE OR REPLACE FUNCTION public.security_settings_review(_id uuid, _approve boolean, _reason text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE uid uuid := public.security_settings_actor(_reason); r record;
BEGIN
  IF _approve IS NULL THEN RAISE EXCEPTION 'invalid_decision' USING ERRCODE = '22023'; END IF;
  SELECT * INTO r FROM public.security_setting_reviews WHERE id = _id FOR UPDATE;
  IF NOT FOUND OR r.status <> 'pending' OR r.expires_at <= now() THEN RAISE EXCEPTION 'review_unavailable' USING ERRCODE = '22023'; END IF;
  IF r.requested_by = uid THEN RAISE EXCEPTION 'self_review_forbidden' USING ERRCODE = '42501'; END IF;
  UPDATE public.security_setting_reviews
     SET status = CASE WHEN _approve THEN 'approved' ELSE 'rejected' END, decided_by = uid, decided_at = now()
   WHERE id = _id;
  RETURN CASE WHEN _approve THEN 'approved' ELSE 'rejected' END;
END $function$
;

CREATE OR REPLACE FUNCTION public.security_settings_update(_changes jsonb, _reason text, _expected timestamp with time zone, _review uuid DEFAULT NULL::uuid)
 RETURNS timestamp with time zone
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE uid uuid := public.security_settings_actor(_reason); cur record; nv jsonb; r record; out_ts timestamptz;
BEGIN
  PERFORM public.security_settings_validate(_changes);
  SELECT value, updated_at INTO cur FROM public.radar_config WHERE key = 'settings' FOR UPDATE;
  IF NOT FOUND OR _expected IS NULL OR cur.updated_at IS DISTINCT FROM _expected THEN RAISE EXCEPTION 'version_conflict' USING ERRCODE = '40001'; END IF;
  nv := cur.value || _changes;
  IF coalesce((nv->>'ssoEnforced')::boolean, false) AND NOT (
       coalesce((nv->>'ssoEnabled')::boolean, false) AND coalesce(nv->>'ssoDomain', '') <> ''
       AND EXISTS (SELECT 1 FROM public.user_roles ur JOIN auth.users u ON u.id = ur.user_id
                   WHERE ur.role = 'admin' AND public.is_active_admin(ur.user_id) AND u.encrypted_password IS NOT NULL))
  THEN RAISE EXCEPTION 'sso_not_ready' USING ERRCODE = '22023'; END IF;
  IF public.security_settings_weakens(cur.value, nv) THEN
    SELECT * INTO r FROM public.security_setting_reviews WHERE id = _review FOR UPDATE;
    IF NOT FOUND OR r.status <> 'approved' OR r.expires_at <= now() OR r.requested_by <> uid
       OR r.decided_by IS NULL OR r.decided_by = uid OR NOT public.is_active_admin(r.decided_by)
       OR r.changes IS DISTINCT FROM _changes OR r.base_version IS DISTINCT FROM _expected
    THEN RAISE EXCEPTION 'independent_review_required' USING ERRCODE = '42501'; END IF;
    UPDATE public.security_setting_reviews SET status = 'applied', applied_at = now() WHERE id = r.id;
  END IF;
  PERFORM set_config('app.security_settings', 'on', true);
  UPDATE public.radar_config SET value = nv WHERE key = 'settings' RETURNING updated_at INTO out_ts;
  PERFORM set_config('app.security_settings', 'off', true);
  INSERT INTO public.admin_activity(user_id, action, target, details)
  VALUES (uid, 'security_settings.update', 'settings',
          jsonb_build_object('changes', _changes, 'reason', btrim(_reason), 'review', _review)::text);
  RETURN out_ts;
END $function$
;

CREATE OR REPLACE FUNCTION public.security_settings_validate(_changes jsonb)
 RETURNS void
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE k text;
BEGIN
  IF jsonb_typeof(_changes) IS DISTINCT FROM 'object' OR _changes = '{}'::jsonb THEN RAISE EXCEPTION 'invalid_changes' USING ERRCODE = '22023'; END IF;
  FOR k IN SELECT jsonb_object_keys(_changes) LOOP
    IF NOT k = ANY(public.security_setting_keys()) THEN RAISE EXCEPTION 'invalid_changes' USING ERRCODE = '22023'; END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM unnest(ARRAY['ssoEnabled','ssoEnforced','requireAdminMfa']) b
             WHERE _changes ? b AND jsonb_typeof(_changes->b) <> 'boolean')
     OR (_changes ? 'ssoDomain' AND (jsonb_typeof(_changes->'ssoDomain') <> 'string'
         OR (_changes->>'ssoDomain' <> '' AND _changes->>'ssoDomain' !~ '^([a-z0-9-]+\.)+[a-z]{2,}$')))
     OR (_changes ? 'signupMode' AND _changes->>'signupMode' IS DISTINCT FROM 'open'
         AND _changes->>'signupMode' IS DISTINCT FROM 'allowed_domains' AND _changes->>'signupMode' IS DISTINCT FROM 'invite_only')
     OR (_changes ? 'allowedDomains' AND (jsonb_typeof(_changes->'allowedDomains') <> 'array' OR EXISTS (
         SELECT 1 FROM jsonb_array_elements(_changes->'allowedDomains') d
         WHERE jsonb_typeof(d) <> 'string' OR d #>> '{}' !~ '^([a-z0-9-]+\.)+[a-z]{2,}$')))
  THEN RAISE EXCEPTION 'invalid_changes' USING ERRCODE = '22023'; END IF;
END $function$
;

CREATE OR REPLACE FUNCTION public.security_settings_weakens(_old jsonb, _new jsonb)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT coalesce((_old->>'requireAdminMfa')::boolean, false) AND NOT coalesce((_new->>'requireAdminMfa')::boolean, false)
    OR public.security_signup_rank(_new) > public.security_signup_rank(_old)
    OR (public.security_signup_rank(_new) = 1 AND EXISTS (
         SELECT 1 FROM jsonb_array_elements_text(coalesce(_new->'allowedDomains','[]')) d
         WHERE NOT coalesce(_old->'allowedDomains','[]') ? d))
$function$
;

CREATE OR REPLACE FUNCTION public.security_signup_rank(_v jsonb)
 RETURNS integer
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT CASE
    WHEN _v->>'signupMode' = 'open' THEN 2
    WHEN _v->>'signupMode' = 'invite_only' THEN 0
    WHEN _v->>'signupMode' = 'allowed_domains' THEN 1
    WHEN _v ? 'signupMode' THEN 0
    WHEN jsonb_typeof(_v->'allowedDomains') = 'array' AND jsonb_array_length(_v->'allowedDomains') > 0 THEN 1
    ELSE 0 END
$function$
;

CREATE OR REPLACE FUNCTION public.security_summary(_from timestamp with time zone DEFAULT NULL::timestamp with time zone, _to timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  _admin boolean := public.security_require();
  _t timestamptz := least(coalesce(_to, now() + interval '1 minute'), now() + interval '1 day');
  _f timestamptz := greatest(coalesce(_from, _t - interval '30 days'), _t - interval '366 days');
  _out jsonb;
BEGIN
  WITH src AS MATERIALIZED (SELECT * FROM public.security_event_source(_f, _t))
  SELECT jsonb_build_object(
    'from', _f, 'to', _t,
    'total', (SELECT count(*) FROM src),
    'byCategory', coalesce((SELECT jsonb_object_agg(c.category, c.n) FROM
        (SELECT x.category, count(*) n FROM src x GROUP BY 1) c), '{}'::jsonb),
    'bySeverity', coalesce((SELECT jsonb_object_agg(c.severity, c.n) FROM
        (SELECT x.severity, count(*) n FROM src x GROUP BY 1) c), '{}'::jsonb),
    'unauthorized', (SELECT count(*) FROM src x WHERE x.category IN ('unauthorized','permission_denied')),
    'suspicious', (SELECT count(*) FROM src x
        WHERE x.category IN ('suspicious','ai_security','origin_rejected') OR x.severity IN ('high','critical')),
    'failedLogins', NULL,
    'authSource', coalesce((SELECT max(x.source) FROM src x WHERE x.category = 'auth'), 'none'),
    'daily', coalesce((SELECT jsonb_agg(jsonb_build_object('day', d.d, 'count', d.n) ORDER BY d.d) FROM
        (SELECT date_trunc('day', x.occurred_at)::date d, count(*) n FROM src x GROUP BY 1) d), '[]'::jsonb),
    'topResources', coalesce((SELECT jsonb_agg(jsonb_build_object('resource', t.resource, 'count', t.n) ORDER BY t.n DESC, t.resource) FROM
        (SELECT x.resource, count(*) n FROM src x
          WHERE x.resource <> '' AND x.category IN ('unauthorized','permission_denied','rate_limit','origin_rejected')
          GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 10) t), '[]'::jsonb),
    'recentCritical', coalesce((SELECT jsonb_agg(jsonb_build_object(
          'eventId', r.event_id, 'occurredAt', r.occurred_at, 'category', r.category, 'severity', r.severity,
          'action', r.action, 'resource', r.resource, 'requestId', r.request_id,
          'actor', CASE WHEN _admin THEN r.actor_email ELSE public.security_mask_email(r.actor_email) END)
          ORDER BY r.occurred_at DESC) FROM
        (SELECT * FROM src x WHERE x.severity IN ('high','critical')
          ORDER BY x.occurred_at DESC LIMIT 10) r), '[]'::jsonb)
  ) INTO _out;
  RETURN _out;
END $function$
;

CREATE OR REPLACE FUNCTION public.security_viewer_set(_user uuid, _grant boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_active_admin(auth.uid()) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  PERFORM public.feature_require('security_audit', auth.uid());
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = _user) THEN
    RAISE EXCEPTION 'unknown_user' USING ERRCODE = '22023';
  END IF;
  IF _grant THEN
    INSERT INTO public.security_viewers(user_id, granted_by) VALUES (_user, auth.uid())
      ON CONFLICT (user_id) DO NOTHING;
  ELSE
    DELETE FROM public.security_viewers WHERE user_id = _user;
  END IF;
  INSERT INTO public.admin_activity(user_id, email, action, target, details, source, outcome)
  VALUES (auth.uid(), (SELECT email FROM auth.users WHERE id = auth.uid()),
    CASE WHEN _grant THEN 'security.viewer_granted' ELSE 'security.viewer_revoked' END,
    _user::text, NULL, 'database', 'success');
END $function$
;

CREATE OR REPLACE FUNCTION public.security_viewers_list()
 RETURNS TABLE(user_id uuid, email text, granted_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_active_admin(auth.uid()) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  PERFORM public.feature_require('security_audit', auth.uid());
  RETURN QUERY SELECT v.user_id, u.email::text, v.granted_at
    FROM public.security_viewers v LEFT JOIN auth.users u ON u.id = v.user_id
    ORDER BY v.granted_at DESC LIMIT 500;
END $function$
;

CREATE OR REPLACE FUNCTION public.session_policy_ok(_user_id uuid, _role app_role)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  s jsonb;
  claims jsonb := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
  is_sso boolean;
begin
  -- Only the signed-in caller's own session is judged; service-role/internal checks are unaffected.
  if claims is null or auth.uid() is null or _user_id is distinct from auth.uid() then return true; end if;
  select value into s from public.radar_config where key = 'settings';
  if s is null then return true; end if;
  if _role = 'admin' and coalesce((s->>'requireAdminMfa')::boolean, false)
     and coalesce(claims->>'aal', 'aal1') <> 'aal2' then
    return false;
  end if;
  if coalesce((s->>'ssoEnforced')::boolean, false) and coalesce((s->>'ssoEnabled')::boolean, false)
     and _role <> 'admin' then
    -- password sessions stay allowed only for admins (break-glass); others must come through SSO
    select exists (select 1 from jsonb_array_elements(coalesce(claims->'amr','[]'::jsonb)) a
                   where a->>'method' like 'sso%') into is_sso;
    if not is_sso then return false; end if;
  end if;
  return true;
end $function$
;

CREATE OR REPLACE FUNCTION public.set_user_role(_target uuid, _role app_role)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if auth.uid() is null or not public.has_role(auth.uid(), 'admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if _role not in ('admin','editor','viewer') then raise exception 'invalid_role'; end if;
  perform pg_advisory_xact_lock(hashtext('public.user_roles.admins'));
  if not exists (select 1 from auth.users where id = _target) then raise exception 'not_found'; end if;
  insert into public.user_roles(user_id, role) values (_target, _role)
  on conflict (user_id) do update set role = excluded.role
  where public.user_roles.role is distinct from excluded.role;
end $function$
;

CREATE OR REPLACE FUNCTION public.signup_email_allowed(_email text, _confirmed boolean)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  doms jsonb;
  e text := lower(trim(coalesce(_email,'')));
  d text;
begin
  select value->'allowedDomains' into doms from public.radar_config where key = 'settings';
  if doms is null or jsonb_typeof(doms) <> 'array' or jsonb_array_length(doms) = 0 then
    return true; -- no list configured: same rule as the app (any valid email)
  end if;
  if not _confirmed then return false; end if; -- domain claims count only for verified mailboxes
  if e !~ '^[^@\s]+@[^@\s]+$' then return false; end if;
  d := split_part(e, '@', 2);
  return exists (select 1 from jsonb_array_elements_text(doms) x where lower(x) = d);
end $function$
;

CREATE OR REPLACE FUNCTION public.stewardship_upsert(_item text, _p jsonb, _expected_revision integer, _reason text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE cur public.technology_stewardship; nxt date; rev integer; rel jsonb; rels jsonb; deps text[]; existed boolean;
BEGIN
 IF NOT (public.feature_allowed('reviews',auth.uid()) OR public.feature_allowed('dependencies',auth.uid())) THEN RAISE EXCEPTION 'feature_disabled' USING ERRCODE='42501'; END IF;
  IF NOT public.technology_metadata_allowed(auth.uid(),_item,(SELECT data->>'quadrant' FROM public.radar_items WHERE id=_item)) THEN RAISE EXCEPTION 'editors only' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.radar_items WHERE id = _item) THEN RAISE EXCEPTION 'unknown technology'; END IF;
  PERFORM 1 FROM public.radar_items WHERE id = _item FOR UPDATE;
  SELECT * INTO cur FROM public.technology_stewardship WHERE item_id = _item FOR UPDATE;
  existed := FOUND;
  IF NOT existed AND coalesce(_expected_revision, 0) <> 0 THEN RAISE EXCEPTION 'revision conflict' USING ERRCODE = '40001'; END IF;
  IF existed AND cur.revision <> coalesce(_expected_revision, -1) THEN RAISE EXCEPTION 'revision conflict' USING ERRCODE = '40001'; END IF;
  IF _p ? 'relations' THEN
    rels := _p->'relations';
  ELSE
    SELECT coalesce(jsonb_agg(r), '[]'::jsonb) INTO rels
      FROM jsonb_array_elements(coalesce(cur.relations, '[]'::jsonb)) r WHERE r->>'type' <> 'depends_on';
    SELECT rels || coalesce(jsonb_agg(jsonb_build_object('target', d, 'type', 'depends_on', 'note', '')), '[]'::jsonb)
      INTO rels FROM jsonb_array_elements_text(coalesce(_p->'dependencies', '[]'::jsonb)) d;
  END IF;
  IF jsonb_typeof(rels) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'relations must be an array'; END IF;
  IF jsonb_array_length(rels) > 50 THEN RAISE EXCEPTION 'at most 50 relations'; END IF;
  FOR rel IN SELECT value FROM jsonb_array_elements(rels) LOOP
    IF jsonb_typeof(rel) IS DISTINCT FROM 'object'
       OR jsonb_typeof(rel->'target') IS DISTINCT FROM 'string'
       OR coalesce(rel->>'type', '') NOT IN ('depends_on','replaces','integrates_with')
       OR jsonb_typeof(rel->'note') IS DISTINCT FROM 'string'
       OR length(rel->>'note') > 280
       OR NOT EXISTS (SELECT 1 FROM public.radar_items WHERE id = rel->>'target') THEN
      RAISE EXCEPTION 'invalid relation';
    END IF;
  END LOOP;
  IF rels IS DISTINCT FROM coalesce(nullif(cur.relations, '[]'::jsonb),
      (SELECT coalesce(jsonb_agg(jsonb_build_object('target', d, 'type', 'depends_on', 'note', '')), '[]'::jsonb) FROM unnest(cur.dependencies) d))
      AND length(trim(coalesce(_reason, ''))) < 5 THEN RAISE EXCEPTION 'a reason is required to change relations'; END IF;
  SELECT coalesce(array_agg(DISTINCT r->>'target'), '{}') INTO deps FROM jsonb_array_elements(rels) r WHERE r->>'type' = 'depends_on';
  nxt := nullif(_p->>'next_review', '')::date;
  IF existed AND nxt IS DISTINCT FROM cur.next_review AND length(trim(coalesce(_reason, ''))) < 5 THEN
    RAISE EXCEPTION 'a reason is required to change the review date';
  END IF;
  INSERT INTO public.technology_stewardship AS t(item_id, owner_user_id, owner_team, criticality, next_review, plan_kind,
    replacement_id, migration_milestone, sunset_date, dependencies, relations, adr_links, updated_by)
  VALUES (_item, nullif(_p->>'owner_user_id','')::uuid, coalesce(_p->>'owner_team',''), coalesce(_p->>'criticality','normal'), nxt,
    coalesce(_p->>'plan_kind','none'), nullif(_p->>'replacement_id',''), coalesce(_p->>'migration_milestone',''),
    nullif(_p->>'sunset_date','')::date,
    deps, rels,
    coalesce(ARRAY(SELECT jsonb_array_elements_text(coalesce(_p->'adr_links','[]'::jsonb))), '{}'), auth.uid())
  ON CONFLICT (item_id) DO UPDATE SET owner_user_id = excluded.owner_user_id, owner_team = excluded.owner_team,
    criticality = excluded.criticality, next_review = excluded.next_review, plan_kind = excluded.plan_kind,
    replacement_id = excluded.replacement_id, migration_milestone = excluded.migration_milestone, sunset_date = excluded.sunset_date,
    dependencies = excluded.dependencies, relations = excluded.relations, adr_links = excluded.adr_links, revision = t.revision + 1, updated_at = now(), updated_by = auth.uid()
  RETURNING revision INTO rev;
  IF EXISTS (SELECT 1 FROM unnest(coalesce(ARRAY(SELECT jsonb_array_elements_text(coalesce(_p->'adr_links','[]'::jsonb))), '{}')) u WHERE u !~ '^https://') THEN
    RAISE EXCEPTION 'ADR links must be https URLs';
  END IF;
  IF NOT existed OR nxt IS DISTINCT FROM cur.next_review THEN
    INSERT INTO public.review_events(item_id, kind, old_date, new_date, reason, actor) VALUES (_item, 'set', cur.next_review, nxt, coalesce(_reason,''), auth.uid());
  END IF;
  INSERT INTO public.review_events(item_id, kind, reason, detail, actor)
  VALUES (_item, 'plan', coalesce(_reason,''), _p - 'next_review', auth.uid());
  RETURN rev;
END $function$
;

CREATE OR REPLACE FUNCTION public.submit_technology_request(_kind text, _item_id text, _payload jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE rid uuid;
BEGIN
 PERFORM public.feature_require_operation('requests');
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 IF NOT public.request_owner_eligible(auth.uid()) THEN RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501'; END IF;
 _payload := public.request_payload_check(_kind, _item_id, _payload);
 IF _kind='add' THEN _item_id := NULL; END IF;
 INSERT INTO public.technology_requests(user_id,kind,item_id,payload) VALUES(auth.uid(),_kind,_item_id,_payload) RETURNING id INTO rid;
 RETURN rid;
END $function$
;

CREATE OR REPLACE FUNCTION public.sync_radar_item_public()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if coalesce((select approved_only from public.radar_publish_policy where id = 1), false) then
    return coalesce(new, old);
  end if;
  if tg_op = 'DELETE' then
    delete from public.radar_items_public where id = old.id;
    return old;
  end if;
  if tg_op = 'UPDATE' and old.id <> new.id then
    delete from public.radar_items_public where id = old.id;
  end if;
  insert into public.radar_items_public(id, data, sort, updated_at)
  values (new.id, public.sanitize_radar_item(new.data), new.sort, new.updated_at)
  on conflict (id) do update set data = excluded.data, sort = excluded.sort, updated_at = excluded.updated_at;
  return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.team_owners_admin()
 RETURNS TABLE(team_id uuid, owner_user_id uuid)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  BEGIN
    IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'admins only' USING ERRCODE='42501'; END IF;
    RETURN QUERY SELECT t.id, t.owner_user_id FROM public.teams t;
  END $function$
;

CREATE OR REPLACE FUNCTION public.team_upsert(_id uuid, _name text, _owner uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _uid uuid := auth.uid(); _out uuid;
BEGIN
  IF _uid IS NULL OR NOT public.is_active_admin(_uid) THEN RAISE EXCEPTION 'admins only' USING ERRCODE='42501'; END IF;
  IF _owner IS NOT NULL AND NOT EXISTS (SELECT 1 FROM auth.users WHERE id=_owner) THEN
    RAISE EXCEPTION 'unknown owner' USING ERRCODE='22023';
  END IF;
  IF _id IS NULL THEN
    INSERT INTO public.teams(name, owner_user_id) VALUES (btrim(_name), _owner) RETURNING id INTO _out;
  ELSE
    UPDATE public.teams SET name=btrim(_name), owner_user_id=_owner WHERE id=_id RETURNING id INTO _out;
    IF _out IS NULL THEN RAISE EXCEPTION 'unknown team' USING ERRCODE='22023'; END IF;
  END IF;
  INSERT INTO public.team_usage_events(actor, action, team_id, detail)
  VALUES (_uid, CASE WHEN _id IS NULL THEN 'team.create' ELSE 'team.update' END, _out,
          jsonb_build_object('name', btrim(_name), 'owner', _owner));
  RETURN _out;
END $function$
;

CREATE OR REPLACE FUNCTION public.team_usage_hold_notify()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _owners uuid[];
BEGIN
  IF lower(coalesce(NEW.data->>'ring','')) = 'hold'
     AND lower(coalesce(OLD.data->>'ring','')) IS DISTINCT FROM 'hold' THEN
    SELECT array_agg(DISTINCT t.owner_user_id) INTO _owners
    FROM public.team_usage u JOIN public.teams t ON t.id=u.team_id
    WHERE u.item_id=NEW.id AND u.status IN ('evaluating','using') AND t.owner_user_id IS NOT NULL;
    IF _owners IS NOT NULL THEN
      PERFORM public.notify_users(_owners, 'team-hold:'||NEW.id||':'||extract(epoch from now())::bigint,
        'team_hold', NEW.id,
        coalesce(NEW.data->>'name',NEW.id)||' moved to Hold — your team uses it',
        '');
    END IF;
  END IF;
  RETURN NEW;
END $function$
;

CREATE OR REPLACE FUNCTION public.team_usage_set(_team uuid, _item text, _status text, _since date DEFAULT NULL::date, _note text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _uid uuid := auth.uid(); _owner uuid;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'sign in required' USING ERRCODE='42501'; END IF;
  SELECT owner_user_id INTO _owner FROM public.teams WHERE id=_team;
  IF NOT FOUND THEN RAISE EXCEPTION 'unknown team' USING ERRCODE='22023'; END IF;
  IF NOT (public.is_active_admin(_uid) OR _owner = _uid) THEN
    RAISE EXCEPTION 'only admins or the team owner' USING ERRCODE='42501';
  END IF;
  IF _status IS NULL THEN
    DELETE FROM public.team_usage WHERE team_id=_team AND item_id=_item;
  ELSE
    IF _status NOT IN ('evaluating','using','retiring') THEN RAISE EXCEPTION 'invalid status' USING ERRCODE='22023'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.radar_items WHERE id=_item) THEN RAISE EXCEPTION 'unknown technology' USING ERRCODE='22023'; END IF;
    INSERT INTO public.team_usage(team_id,item_id,status,since,note,updated_by,updated_at)
    VALUES (_team,_item,_status,coalesce(_since,current_date),nullif(btrim(coalesce(_note,'')),''),_uid,now())
    ON CONFLICT (team_id,item_id) DO UPDATE SET status=EXCLUDED.status, since=EXCLUDED.since,
      note=EXCLUDED.note, updated_by=EXCLUDED.updated_by, updated_at=now();
  END IF;
  INSERT INTO public.team_usage_events(actor, action, team_id, item_id, detail)
  VALUES (_uid, CASE WHEN _status IS NULL THEN 'usage.remove' ELSE 'usage.set' END, _team, _item,
          jsonb_build_object('status', _status, 'since', _since, 'note', _note));
END $function$
;

CREATE OR REPLACE FUNCTION public.team_usage_suggestions()
 RETURNS TABLE(item_id text, legacy_name text, team_id uuid, team_name text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'admins only' USING ERRCODE='42501'; END IF;
  RETURN QUERY
  SELECT r.id, btrim(part), t.id, t.name
  FROM public.radar_items r
  CROSS JOIN LATERAL regexp_split_to_table(coalesce(r.data->>'teamsUsing',''), '[,،;|\n]+') AS part
  JOIN public.teams t ON lower(btrim(t.name)) = lower(btrim(part))
  WHERE btrim(part) <> ''
    AND NOT EXISTS (SELECT 1 FROM public.team_usage u WHERE u.team_id=t.id AND u.item_id=r.id);
END $function$
;

CREATE OR REPLACE FUNCTION public.team_webhook_enqueue()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE ev text; snapshot jsonb;
BEGIN
  IF NOT public.feature_enabled('webhooks') OR NOT EXISTS (SELECT 1 FROM public.webhook_channels WHERE enabled) THEN RETURN NEW; END IF;
  IF auth.uid() IS NOT NULL AND NOT (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'editor')) THEN RETURN NEW; END IF;
  IF NEW.before IS NULL AND NEW.after IS NOT NULL THEN ev := 'added';
  ELSIF NEW.after IS NULL AND NEW.before IS NOT NULL THEN ev := 'removed';
  ELSIF NEW.after->>'ring' IS DISTINCT FROM NEW.before->>'ring' THEN ev := 'ring_move';
  ELSE RETURN NEW; END IF;
  snapshot := coalesce(NEW.after, NEW.before);
  INSERT INTO public.team_webhook_queue(change_event_id,item_id,from_ring,to_ring,reason,event,item_snapshot)
  VALUES(NEW.id,NEW.item_id,NEW.before->>'ring',coalesce(snapshot->>'ring','unknown'),left(NEW.reason,500),ev,snapshot)
  ON CONFLICT DO NOTHING;
  RETURN NEW;
END $function$
;

CREATE OR REPLACE FUNCTION public.tech_feedback_report(_days integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE result jsonb;
BEGIN
 PERFORM public.insights_require_admin();
 IF NOT public.feature_allowed('tech_feedback', auth.uid()) THEN RAISE EXCEPTION 'feature_disabled' USING ERRCODE='42501'; END IF;
 IF _days IS NULL OR _days NOT IN (7,30,90,365) THEN RAISE EXCEPTION 'invalid_period'; END IF;
 WITH f AS (SELECT * FROM public.tech_feedback WHERE created_at > now() - make_interval(days => _days)),
 per AS (SELECT item_id, count(*)::int AS votes, count(*) FILTER (WHERE helpful)::int AS yes, max(created_at) AS last_at FROM f GROUP BY item_id)
 SELECT jsonb_build_object(
  'rows', coalesce((SELECT jsonb_agg(jsonb_build_object(
    'itemId', p.item_id, 'name', coalesce(pub.data->>'name', p.item_id), 'nameAr', coalesce(pub.data->>'nameAr',''),
    'votes', p.votes, 'helpful', p.yes, 'notHelpful', p.votes - p.yes, 'helpfulPct', round(100.0 * p.yes / p.votes)::int,
    'lastAt', p.last_at,
    'reasons', coalesce((SELECT jsonb_object_agg(x.reason, x.n) FROM (SELECT unnest(reasons) AS reason, count(*) AS n FROM f WHERE f.item_id=p.item_id GROUP BY 1) x), '{}'::jsonb),
    'comments', coalesce((SELECT jsonb_agg(jsonb_build_object('text', y.comment, 'at', y.created_at) ORDER BY y.created_at DESC)
       FROM (SELECT comment, created_at FROM f WHERE f.item_id=p.item_id AND comment IS NOT NULL ORDER BY created_at DESC LIMIT 5) y), '[]'::jsonb)
   ) ORDER BY (p.yes::numeric / p.votes), p.votes DESC, p.item_id)
   FROM per p LEFT JOIN public.radar_items_public pub ON pub.id = p.item_id), '[]'::jsonb),
  'totals', jsonb_build_object('votes', (SELECT count(*) FROM f), 'helpful', (SELECT count(*) FROM f WHERE helpful),
    'comments', (SELECT count(*) FROM f WHERE comment IS NOT NULL))) INTO result;
 RETURN result;
END $function$
;

CREATE OR REPLACE FUNCTION public.tech_feedback_submit(_item text, _helpful boolean, _reasons text[], _comment text, _browser text, _user uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE r text[] := coalesce(_reasons,'{}'); c text := nullif(btrim(coalesce(_comment,'')),''); s text; v text; k text;
BEGIN
 IF NOT public.feature_enabled('tech_feedback') THEN RETURN 'disabled'; END IF;
 IF _item IS NULL OR length(_item) > 120 OR _helpful IS NULL
    OR NOT EXISTS (SELECT 1 FROM public.radar_items_public WHERE id=_item) THEN RETURN 'rejected'; END IF;
 IF array_position(r, NULL) IS NOT NULL OR cardinality(r) > 4
    OR NOT (r <@ ARRAY['outdated','missing_info','unclear','wrong_ring']::text[])
    OR (SELECT count(DISTINCT x) FROM unnest(r) x) <> cardinality(r) THEN RETURN 'rejected'; END IF;
 IF c IS NOT NULL AND (length(c) > 500 OR c ~ '[<>]') THEN RETURN 'rejected'; END IF;
 IF _helpful AND (cardinality(r) > 0 OR c IS NOT NULL) THEN RETURN 'rejected'; END IF;
 IF _user IS NULL AND (_browser IS NULL OR _browser !~ '^[A-Za-z0-9_-]{22,64}$') THEN RETURN 'rejected'; END IF;
 IF _user IS NOT NULL AND NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id=_user AND (u.banned_until IS NULL OR u.banned_until <= now())) THEN RETURN 'rejected'; END IF;
 SELECT salt INTO s FROM public.tech_feedback_salt WHERE id;
 k := CASE WHEN _user IS NULL THEN 'browser' ELSE 'account' END;
 v := encode(sha256(convert_to(s||'|'||k||'|'||coalesce(_user::text,_browser),'UTF8')),'hex');
 PERFORM pg_advisory_xact_lock(hashtext('feedback:'||v||':'||_item));
 IF EXISTS (SELECT 1 FROM public.tech_feedback WHERE voter=v AND item_id=_item AND created_at > now() - interval '30 days') THEN RETURN 'duplicate'; END IF;
 INSERT INTO public.tech_feedback(item_id,helpful,reasons,comment,voter,voter_kind) VALUES (_item,_helpful,r,c,v,k);
 RETURN 'accepted';
END $function$
;

CREATE OR REPLACE FUNCTION public.tech_feedback_summary_plan(_from timestamp with time zone, _to timestamp with time zone)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
 WITH f AS (SELECT * FROM public.tech_feedback WHERE created_at >= _from AND created_at < _to),
 per AS (SELECT item_id, count(*)::int AS votes, count(*) FILTER (WHERE helpful)::int AS yes FROM f GROUP BY item_id HAVING count(*) FILTER (WHERE NOT helpful) > 0),
 top AS (SELECT * FROM per ORDER BY (yes::numeric / votes), votes DESC, item_id LIMIT 5)
 SELECT coalesce(jsonb_agg(jsonb_build_object('id', t.item_id, 'name', coalesce(p.data->>'name', t.item_id), 'nameAr', coalesce(p.data->>'nameAr',''),
   'votes', t.votes, 'helpfulPct', round(100.0 * t.yes / t.votes)::int,
   'reasons', coalesce((SELECT jsonb_agg(jsonb_build_object('reason', x.reason, 'count', x.n) ORDER BY x.n DESC, x.reason)
     FROM (SELECT unnest(reasons) AS reason, count(*)::int AS n FROM f WHERE f.item_id=t.item_id GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 3) x), '[]'::jsonb))
   ORDER BY (t.yes::numeric / t.votes), t.votes DESC, t.item_id), '[]'::jsonb)
 FROM top t LEFT JOIN public.radar_items_public p ON p.id = t.item_id
$function$
;

CREATE OR REPLACE FUNCTION public.tech_feedback_summary_preview()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE m timestamptz := date_trunc('month', now() AT TIME ZONE 'Asia/Riyadh') AT TIME ZONE 'Asia/Riyadh';
BEGIN
 PERFORM public.insights_require_admin();
 RETURN jsonb_build_object(
  'enabled', public.feature_enabled('tech_feedback_summary'),
  'deliveryReleased', (SELECT summary_delivery_released FROM public.tech_feedback_settings WHERE id),
  'lastRun', (SELECT jsonb_build_object('at', ran_at, 'result', result) FROM public.tech_feedback_summary_runs ORDER BY ran_at DESC LIMIT 1),
  'items', public.tech_feedback_summary_plan(m, now()));
END $function$
;

CREATE OR REPLACE FUNCTION public.tech_feedback_summary_run()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE today date := (now() AT TIME ZONE 'Asia/Riyadh')::date; first_day date; month_key text := to_char(today,'YYYY-MM');
 period_to timestamptz := date_trunc('month', now() AT TIME ZONE 'Asia/Riyadh') AT TIME ZONE 'Asia/Riyadh';
 items jsonb; admins uuid[]; key text; result jsonb; n integer;
BEGIN
 IF NOT public.feature_enabled('tech_feedback_summary') THEN RETURN jsonb_build_object('skipped','feature_disabled'); END IF;
 IF NOT coalesce((SELECT summary_delivery_released FROM public.tech_feedback_settings WHERE id),false) THEN RETURN jsonb_build_object('skipped','live_delivery_hold'); END IF;
 first_day := date_trunc('month', today)::date;
 WHILE NOT public.is_working_day(first_day) LOOP first_day := first_day + 1; END LOOP;
 IF today <> first_day THEN RETURN jsonb_build_object('skipped','not_first_working_day'); END IF;
 PERFORM pg_advisory_xact_lock(hashtext('feedback-summary:'||month_key));
 IF EXISTS (SELECT 1 FROM public.tech_feedback_summary_runs WHERE month=month_key) THEN RETURN jsonb_build_object('skipped','already_run'); END IF;
 items := public.tech_feedback_summary_plan(period_to - interval '1 month', period_to);
 n := jsonb_array_length(items);
 SELECT array_agg(u.id ORDER BY u.id) INTO admins FROM auth.users u
  WHERE (u.banned_until IS NULL OR u.banned_until <= now()) AND public.is_active_admin(u.id) AND public.feature_allowed('follows', u.id);
 IF n > 0 AND cardinality(coalesce(admins,'{}')) > 0 THEN
  key := 'feedback-summary:'||month_key;
  PERFORM public.notify_users(admins, key, 'ops_alert', NULL,
   'Feedback this month: '||n||' technologies were rated least helpful.', '');
  UPDATE public.notification_outbox SET payload = payload || jsonb_build_object('feedback_items', items) WHERE event_key = key;
  UPDATE public.notifications SET feedback_items = items,
   title_ar = 'ملاحظات هذا الشهر: '||n||' تقنيات حصلت على أدنى تقييم للفائدة.'
  WHERE dedupe_key = key;
 END IF;
 result := jsonb_build_object('month', month_key, 'items', n, 'recipients', CASE WHEN n > 0 THEN cardinality(coalesce(admins,'{}')) ELSE 0 END);
 INSERT INTO public.tech_feedback_summary_runs(month, result) VALUES (month_key, result);
 RETURN result;
END $function$
;

CREATE OR REPLACE FUNCTION public.technology_access_state_on_item()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
 INSERT INTO public.technology_access_state(item_id,created_on)
 VALUES(NEW.id, public.technology_baseline_date(NEW.id))
 ON CONFLICT(item_id) DO UPDATE SET created_on=excluded.created_on
 WHERE technology_access_state.created_on IS NULL;
 RETURN NEW;
END $function$
;

CREATE OR REPLACE FUNCTION public.technology_baseline_date(_item text)
 RETURNS date
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
 SELECT least(coalesce(
   (SELECT min(e.created_at AT TIME ZONE 'Asia/Riyadh')::date FROM public.radar_change_events e WHERE e.item_id=_item),
   (SELECT (i.updated_at AT TIME ZONE 'Asia/Riyadh')::date FROM public.radar_items i WHERE i.id=_item),
   current_date), current_date)
$function$
;

CREATE OR REPLACE FUNCTION public.technology_cybersecurity_set(_user uuid, _grant boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
 IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'Admins only' USING ERRCODE='42501'; END IF;
 IF _user IS NULL OR _grant IS NULL OR NOT public.is_role_holder(_user) THEN RAISE EXCEPTION 'invalid_user'; END IF;
 IF _grant THEN INSERT INTO public.technology_cybersecurity_grants(user_id,granted_by) VALUES(_user,auth.uid()) ON CONFLICT(user_id) DO NOTHING;
 ELSE DELETE FROM public.technology_cybersecurity_grants WHERE user_id=_user; END IF;
 INSERT INTO public.admin_activity(user_id,action,target,details) VALUES(auth.uid(),'technology.cybersecurity_grant',_user::text,_grant::text);
END $function$
;

CREATE OR REPLACE FUNCTION public.technology_cycle_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
 IF NEW.cycle_days IS DISTINCT FROM (CASE WHEN TG_OP='UPDATE' THEN OLD.cycle_days ELSE NULL END) AND (NEW.cycle_days<1 OR NEW.cycle_days>181) THEN
   RAISE EXCEPTION 'review_cycle_exceeds_six_months';
 END IF;
 RETURN NEW;
END $function$
;

CREATE OR REPLACE FUNCTION public.technology_explicit_quadrant(_uid uuid, _quadrant text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
 SELECT public.is_role_holder(_uid) AND (public.is_active_admin(_uid) OR
 (public.has_role(_uid,'editor') AND EXISTS (SELECT 1 FROM public.editor_quadrants WHERE user_id=_uid AND quadrant=_quadrant))
 OR ((EXISTS (SELECT 1 FROM public.perm_user_quadrants WHERE user_id=_uid AND quadrant_id=_quadrant AND public.perm_live(expires_at))
      OR EXISTS (SELECT 1 FROM public.perm_group_quadrants gq JOIN public.perm_group_members m ON m.group_id=gq.group_id
                 WHERE m.user_id=_uid AND gq.quadrant_id=_quadrant))
     AND public.perm_can_quadrant(_uid,_quadrant,true)))
$function$
;

CREATE OR REPLACE FUNCTION public.technology_item_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE uid uuid:=auth.uid(); old_data jsonb; k text; staff boolean; owner boolean; secured boolean; restored boolean:=false;
BEGIN
 IF uid IS NULL THEN
   IF auth.role()='service_role' OR session_user='postgres' THEN RETURN coalesce(NEW,OLD); END IF;
   RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501';
 END IF;
 IF NOT public.is_role_holder(uid) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
 IF TG_OP='DELETE' THEN
   IF NOT public.technology_explicit_quadrant(uid,OLD.data->>'quadrant') THEN RAISE EXCEPTION 'quadrant_not_allowed' USING ERRCODE='42501'; END IF;
   RETURN OLD;
 END IF;
 IF TG_OP='UPDATE' AND NEW.id IS DISTINCT FROM OLD.id THEN RAISE EXCEPTION 'identity_locked'; END IF;
 IF NEW.data->>'id' IS DISTINCT FROM NEW.id THEN RAISE EXCEPTION 'identity_locked'; END IF;
 PERFORM public.radar_validate_item_fields(NEW.data);
 old_data:=CASE WHEN TG_OP='UPDATE' THEN OLD.data ELSE '{}' END;
 -- Exact historical restores only; no source flag alone can authorize new legacy values.
 IF TG_OP='INSERT' AND public.is_active_admin(uid) AND current_setting('radar.source',true) LIKE 'restore%' THEN
   SELECT EXISTS(SELECT 1 FROM public.radar_change_events WHERE item_id=NEW.id AND "after"=NEW.data) INTO restored;
 END IF;
 secured:=public.technology_security_allowed(uid);
 IF TG_OP='INSERT' THEN
   IF NOT public.technology_explicit_quadrant(uid,NEW.data->>'quadrant') THEN RAISE EXCEPTION 'quadrant_not_allowed' USING ERRCODE='42501'; END IF;
 ELSE
   staff:=public.technology_explicit_quadrant(uid,OLD.data->>'quadrant') AND public.technology_explicit_quadrant(uid,NEW.data->>'quadrant');
   owner:=EXISTS(SELECT 1 FROM public.technology_access_state WHERE item_id=NEW.id AND owner_id=uid);
   IF NOT staff THEN
     IF NEW.sort IS DISTINCT FROM OLD.sort OR NEW.revision IS DISTINCT FROM OLD.revision THEN RAISE EXCEPTION 'metadata_only' USING ERRCODE='42501'; END IF;
     FOR k IN SELECT key FROM (SELECT jsonb_object_keys(old_data) key UNION SELECT jsonb_object_keys(NEW.data) key) keys
       WHERE old_data->key IS DISTINCT FROM NEW.data->key LOOP
       IF k='securityStatus' AND secured THEN CONTINUE; END IF;
       IF owner AND k=ANY(ARRAY['name','nameAr','tags','badge','badgeAr','description','descriptionAr','rationale','rationaleAr','recommendedAlternative','whenToUse','whenNotToUse','techChampion','teamsUsing','license','nextReviewDate','documentationUrl','adrUrl']) THEN CONTINUE; END IF;
       RAISE EXCEPTION 'technology_field_not_allowed: %',k USING ERRCODE='42501';
     END LOOP;
   END IF;
 END IF;
 IF NOT restored AND coalesce(NEW.data->>'securityStatus','') IS DISTINCT FROM coalesce(old_data->>'securityStatus','') AND NOT secured
 AND NOT (TG_OP='INSERT' AND coalesce(NEW.data->>'securityStatus','') IN ('','Pending review')) THEN
   RAISE EXCEPTION 'cybersecurity_approver_required' USING ERRCODE='42501';
 END IF;
 IF NOT restored AND (TG_OP='INSERT' OR coalesce(NEW.data->>'license','') IS DISTINCT FROM coalesce(old_data->>'license',''))
    AND coalesce(NEW.data->>'license','') NOT IN ('Commercial','Opensource') THEN RAISE EXCEPTION 'license_choice_required' USING ERRCODE='23514'; END IF;
 IF TG_OP='INSERT' THEN
   -- Direct additions through the new patch/create wrapper record provenance; imports and restores never claim ownership.
   INSERT INTO public.technology_access_state(item_id) VALUES(NEW.id) ON CONFLICT DO NOTHING;
 END IF;
 IF NOT restored AND NEW.data->>'nextReviewDate' IS DISTINCT FROM old_data->>'nextReviewDate' THEN
   PERFORM public.technology_validate_review(NEW.id,nullif(NEW.data->>'nextReviewDate','')::date);
 END IF;
 RETURN NEW;
END $function$
;

CREATE OR REPLACE FUNCTION public.technology_metadata_allowed(_uid uuid, _id text, _quadrant text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
 SELECT public.is_role_holder(_uid) AND (public.technology_explicit_quadrant(_uid,_quadrant) OR
 EXISTS(SELECT 1 FROM public.technology_access_state WHERE item_id=_id AND owner_id=_uid))
$function$
;

CREATE OR REPLACE FUNCTION public.technology_mutate_base(_op text, _item jsonb, _expected_revision integer, _reason text, _source text DEFAULT 'manage'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE _id text := _item->>'id'; _cur public.radar_items; _cats jsonb; _reason_t text := left(trim(COALESCE(_reason, '')), 300);
  _moved boolean; _new jsonb; _rev int; _status text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.can_edit_items(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501'; END IF;
  IF _op NOT IN ('create','update','move','delete') THEN RAISE EXCEPTION 'invalid_operation'; END IF;
  IF _source NOT IN ('manage','detail','layout','import','modal') THEN RAISE EXCEPTION 'invalid_source'; END IF;
  IF COALESCE(_id, '') = '' OR length(_id) > 120 THEN RAISE EXCEPTION 'invalid_item'; END IF;
  SELECT * INTO _cur FROM public.radar_items WHERE id = _id FOR UPDATE;

  IF _op = 'create' THEN
    IF FOUND THEN RAISE EXCEPTION 'already_exists'; END IF;
  ELSE
    IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
    IF _expected_revision IS NULL OR _expected_revision <> _cur.revision THEN RAISE EXCEPTION 'stale_revision' USING DETAIL = _cur.revision::text; END IF;
  END IF;

  PERFORM set_config('radar.source', _source, true);
  PERFORM set_config('radar.reason', _reason_t, true);

  IF _op = 'delete' THEN
    IF length(_reason_t) < 3 THEN RAISE EXCEPTION 'reason_required'; END IF;
    DELETE FROM public.radar_items WHERE id = _id;   -- the delete event keeps the full tombstone
    RETURN jsonb_build_object('id', _id, 'operation', 'delete');
  END IF;

  PERFORM public.radar_validate_item_fields(_item);

  SELECT value INTO _cats FROM public.radar_config WHERE key = 'categories';
  IF COALESCE(_item->>'name', '') = '' OR length(_item->>'name') > 120 THEN RAISE EXCEPTION 'invalid_name'; END IF;
  IF public.ring_rank(_item->>'ring') IS NULL THEN RAISE EXCEPTION 'invalid_ring'; END IF;
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(COALESCE(_cats, '[]')) c WHERE c->>'id' = _item->>'quadrant') THEN RAISE EXCEPTION 'invalid_quadrant'; END IF;

  IF _op = 'create' THEN
    _new := _item || jsonb_build_object('status', 'new', 'history', jsonb_build_array(jsonb_build_object('date', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD'), 'ring', _item->>'ring', 'note', _reason_t, 'noteAr', _reason_t)));
    INSERT INTO public.radar_items(id, data, sort) VALUES (_id, _new, COALESCE((SELECT max(sort) + 1 FROM public.radar_items), 0)) RETURNING revision INTO _rev;
    RETURN jsonb_build_object('id', _id, 'operation', 'create', 'revision', _rev, 'item', _new);
  END IF;

  _moved := (_cur.data->>'ring') IS DISTINCT FROM (_item->>'ring') OR (_cur.data->>'quadrant') IS DISTINCT FROM (_item->>'quadrant');
  IF _moved AND length(_reason_t) < 3 THEN RAISE EXCEPTION 'reason_required'; END IF;
  IF _op = 'update' AND _moved THEN _op := 'move'; END IF;
  -- Status and history are derived here, never trusted from the client.
  _status := CASE
    WHEN (_cur.data->>'ring') IS DISTINCT FROM (_item->>'ring') THEN
      CASE WHEN public.ring_rank(_item->>'ring') < public.ring_rank(_cur.data->>'ring') THEN 'moved-in' ELSE 'moved-out' END
    ELSE COALESCE(_cur.data->>'status', 'no-change') END;
  _new := _item || jsonb_build_object('status', _status, 'history',
    COALESCE(_cur.data->'history', '[]'::jsonb) || CASE WHEN _moved THEN jsonb_build_array(jsonb_build_object('date', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD'), 'ring', _item->>'ring', 'note', _reason_t, 'noteAr', _reason_t)) ELSE '[]'::jsonb END);
  UPDATE public.radar_items SET data = _new, updated_at = now() WHERE id = _id RETURNING revision INTO _rev;
  RETURN jsonb_build_object('id', _id, 'operation', _op, 'revision', _rev, 'item', _new);
END $function$
;

CREATE OR REPLACE FUNCTION public.technology_owner_set(_item text, _owner uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
 IF NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'Admins only' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM public.radar_items WHERE id=_item FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
 IF _owner IS NOT NULL AND NOT public.is_role_holder(_owner) THEN RAISE EXCEPTION 'invalid_user'; END IF;
 INSERT INTO public.technology_access_state(item_id,owner_id,assigned_by,assigned_at) VALUES(_item,_owner,auth.uid(),now())
 ON CONFLICT(item_id) DO UPDATE SET owner_id=excluded.owner_id,assigned_by=excluded.assigned_by,assigned_at=excluded.assigned_at;
 UPDATE public.technology_stewardship SET owner_user_id=_owner WHERE item_id=_item;
 INSERT INTO public.admin_activity(user_id,action,target,details) VALUES(auth.uid(),'technology.owner_set',_item,coalesce(_owner::text,'unassigned'));
END $function$
;

CREATE OR REPLACE FUNCTION public.technology_patch(_item text, _patch jsonb, _revision integer, _reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE r public.radar_items; d jsonb; k text; moved boolean; note text:=left(trim(coalesce(_reason,'')),300);
BEGIN
 IF NOT public.is_role_holder(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
 PERFORM public.feature_require_operation('tech_detail');
 IF jsonb_typeof(_patch) IS DISTINCT FROM 'object' OR octet_length(_patch::text)>65536 THEN RAISE EXCEPTION 'invalid_patch'; END IF;
 SELECT * INTO r FROM public.radar_items WHERE id=_item FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
 IF _revision IS NULL OR _revision<>r.revision THEN RAISE EXCEPTION 'stale_revision'; END IF;
 FOR k IN SELECT jsonb_object_keys(_patch) LOOP
   IF k=ANY(ARRAY['id','status','history']) THEN RAISE EXCEPTION 'protected_field'; END IF;
 END LOOP;
 d:=r.data||_patch;
 moved:=d->>'ring' IS DISTINCT FROM r.data->>'ring' OR d->>'quadrant' IS DISTINCT FROM r.data->>'quadrant';
 IF moved THEN
   IF length(note)<3 THEN RAISE EXCEPTION 'reason_required'; END IF;
   d:=d-'pos';
   d:=d||jsonb_build_object('status',CASE WHEN d->>'ring' IS DISTINCT FROM r.data->>'ring' THEN CASE WHEN public.ring_rank(d->>'ring')<public.ring_rank(r.data->>'ring') THEN 'moved-in' ELSE 'moved-out' END ELSE r.data->>'status' END,
   'history',coalesce(r.data->'history','[]')||jsonb_build_array(jsonb_build_object('date',current_date,'ring',d->>'ring','note',note,'noteAr',note)));
 END IF;
 IF public.ring_rank(d->>'ring') IS NULL OR coalesce(d->>'name','')='' OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements((SELECT value FROM public.radar_config WHERE key='categories')) c WHERE c->>'id'=d->>'quadrant') THEN RAISE EXCEPTION 'invalid_item'; END IF;
 PERFORM set_config('radar.source','modal',true); PERFORM set_config('radar.reason',note,true);
 UPDATE public.radar_items SET data=d,updated_at=now() WHERE id=_item RETURNING * INTO r;
 RETURN jsonb_build_object('revision',r.revision,'item',r.data);
END $function$
;

CREATE OR REPLACE FUNCTION public.technology_policy_status()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE uid uuid:=auth.uid(); q text[]; entries jsonb;
BEGIN
 IF uid IS NULL OR NOT public.is_role_holder(uid) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
 SELECT coalesce(array_agg(c->>'id'),'{}') INTO q FROM jsonb_array_elements(coalesce((SELECT value FROM public.radar_config WHERE key='categories'),'[]')) c
 WHERE public.technology_explicit_quadrant(uid,c->>'id');
 SELECT coalesce(jsonb_agg(jsonb_build_object('itemId',r.id,
 'metadata',public.technology_metadata_allowed(uid,r.id,r.data->>'quadrant'),
 'cybersecurity',public.technology_security_allowed(uid),
 'move',public.technology_explicit_quadrant(uid,r.data->>'quadrant'),
 'delete',public.technology_explicit_quadrant(uid,r.data->>'quadrant'),
 'quadrants',q,'baseline',public.technology_review_baseline(r.id),
 'reviewLimit',(public.technology_review_baseline(r.id)+interval '6 months')::date,
 'ownerId',CASE WHEN public.is_active_admin(uid) OR s.owner_id=uid THEN s.owner_id ELSE NULL END)),'[]') INTO entries
 FROM public.radar_items r LEFT JOIN public.technology_access_state s ON s.item_id=r.id;
 RETURN jsonb_build_object('installed',true,'items',entries,'createQuadrants',q);
END $function$
;

CREATE OR REPLACE FUNCTION public.technology_request_apply(_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE req public.technology_requests; current_item jsonb; new_id text; cats jsonb; event jsonb;
BEGIN
 IF nullif(current_setting('request.jwt.claims', true), '') IS NOT NULL
    AND coalesce((current_setting('request.jwt.claims', true)::jsonb)->>'role','') IN ('authenticated','anon')
    AND NOT (auth.uid() IS NOT NULL AND public.is_active_admin(auth.uid())) THEN
  RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
 END IF;
 SELECT * INTO req FROM public.technology_requests WHERE id=_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Request not found'; END IF;
 IF req.status IS DISTINCT FROM 'approved' THEN RAISE EXCEPTION 'Request must be approved before publishing'; END IF;
 IF req.published_at IS NOT NULL THEN RAISE EXCEPTION 'Request is already published'; END IF;
 PERFORM set_config('radar.source','request',true);
 PERFORM set_config('radar.request_id',req.id::text,true);
 PERFORM set_config('radar.reason',left(coalesce(req.payload->>'reason',''),300),true);
 IF req.kind='remove' THEN
  SELECT data INTO current_item FROM public.radar_items WHERE id=req.item_id FOR UPDATE;
  IF current_item IS NULL THEN RAISE EXCEPTION 'Technology no longer exists'; END IF;
  INSERT INTO public.radar_snapshots(created_by, operation, item_count, items)
  VALUES (auth.uid(), 'request_remove', 1, jsonb_build_array(current_item));
  DELETE FROM public.radar_items WHERE id=req.item_id;
  RETURN req.item_id;
 END IF;
 IF req.kind='edit' THEN
  SELECT data INTO current_item FROM public.radar_items WHERE id=req.item_id FOR UPDATE;
  IF current_item IS NULL THEN RAISE EXCEPTION 'Technology no longer exists'; END IF;
  UPDATE public.radar_items SET data=current_item || (SELECT coalesce(jsonb_object_agg(k, v),'{}'::jsonb) FROM jsonb_each(req.payload->'changes') AS e(k,v) WHERE k IN ('description','rationale','whenToUse','teamsUsing') AND jsonb_typeof(v)='string'), updated_at=now() WHERE id=req.item_id;
  RETURN req.item_id;
 END IF;
 SELECT value INTO cats FROM public.radar_config WHERE key='categories';
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(cats,'[]'::jsonb)) c WHERE c->>'id'=req.payload->>'quadrant') THEN RAISE EXCEPTION 'Quadrant no longer exists'; END IF;
 event:=jsonb_build_object('date',to_char(now() AT TIME ZONE 'UTC','YYYY-MM-DD'),'ring',req.payload->>'ring','note',req.payload->>'reason','noteAr',req.payload->>'reason');
 IF req.kind='move' THEN
  SELECT data INTO current_item FROM public.radar_items WHERE id=req.item_id FOR UPDATE;
  IF current_item IS NULL THEN RAISE EXCEPTION 'Technology no longer exists'; END IF;
  IF current_item->>'ring' IS DISTINCT FROM req.payload->>'fromRing' THEN RAISE EXCEPTION 'Technology ring changed since submission; submit a fresh request'; END IF;
  UPDATE public.radar_items SET data=(current_item-'pos') || jsonb_build_object('ring',req.payload->>'ring',
    'status',CASE WHEN public.ring_rank(req.payload->>'ring') < public.ring_rank(current_item->>'ring') THEN 'moved-in' ELSE 'moved-out' END,
    'history',coalesce(current_item->'history','[]'::jsonb)||jsonb_build_array(event)),updated_at=now() WHERE id=req.item_id;
  RETURN req.item_id;
 END IF;
 IF EXISTS(SELECT 1 FROM public.radar_items WHERE lower(trim(data->>'name'))=lower(trim(req.payload->>'name'))) THEN RAISE EXCEPTION 'Technology already exists'; END IF;
 new_id:=coalesce(nullif(req.payload->>'proposedId',''),'request-'||req.id::text);
 IF EXISTS(SELECT 1 FROM public.radar_items WHERE id=new_id) THEN new_id:='request-'||req.id::text; END IF;
 INSERT INTO public.radar_items(id,data,sort) VALUES(new_id,coalesce(req.payload->'item','{}'::jsonb) || jsonb_build_object('id',new_id,'name',req.payload->>'name','nameAr',coalesce(req.payload->'item'->>'nameAr',req.payload->>'name'),'quadrant',req.payload->>'quadrant','ring',req.payload->>'ring','status','new','tags',coalesce(req.payload->'item'->'tags','[]'::jsonb),'description',coalesce(req.payload->'item'->>'description',req.payload->>'description'),'descriptionAr',coalesce(req.payload->'item'->>'descriptionAr',req.payload->>'description'),'rationale',coalesce(req.payload->'item'->>'rationale',req.payload->>'reason'),'rationaleAr',coalesce(req.payload->'item'->>'rationaleAr',req.payload->>'reason'),'whenToUse',coalesce(req.payload->'item'->>'whenToUse',req.payload->>'opportunities'),'teamsUsing',coalesce(req.payload->'item'->>'teamsUsing',req.payload->>'department'),'history',jsonb_build_array(event)),coalesce((SELECT max(sort)+1 FROM public.radar_items),0));
 RETURN new_id;
END $function$
;

CREATE OR REPLACE FUNCTION public.technology_requests_defaults()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE p public.governance_policy;
BEGIN
 SELECT * INTO p FROM public.governance_policy WHERE id;
 IF TG_OP='INSERT' THEN
  NEW.stage:='triage'; NEW.revision:=1; NEW.round:=1; NEW.published_at:=NULL; NEW.published_by:=NULL; NEW.decided_at:=NULL;
  NEW.financial_required:=coalesce(p.financial_default,false);
  NEW.stage_due_at:=now()+make_interval(days=>coalesce((p.sla_days->>'triage')::int,2));
 ELSE
  NEW.revision:=OLD.revision+1;
 END IF;
 RETURN NEW;
END $function$
;

CREATE OR REPLACE FUNCTION public.technology_review_baseline(_item text)
 RETURNS date
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
 SELECT coalesce((SELECT last_reviewed FROM public.technology_stewardship WHERE item_id=_item),
 (SELECT created_on FROM public.technology_access_state WHERE item_id=_item))
$function$
;

CREATE OR REPLACE FUNCTION public.technology_review_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE changed boolean; previous_owner uuid;
BEGIN
 IF auth.uid() IS NOT NULL AND NOT public.technology_metadata_allowed(auth.uid(),NEW.item_id,(SELECT data->>'quadrant' FROM public.radar_items WHERE id=NEW.item_id)) THEN
   RAISE EXCEPTION 'technology_not_authorized' USING ERRCODE='42501';
 END IF;
 IF TG_TABLE_NAME='technology_stewardship' THEN
   previous_owner:=CASE WHEN TG_OP='UPDATE' THEN OLD.owner_user_id ELSE NULL END;
   IF NEW.owner_user_id IS DISTINCT FROM previous_owner AND auth.uid() IS NOT NULL AND NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'owner_assignment_admin_only' USING ERRCODE='42501'; END IF;
   IF NEW.owner_user_id IS DISTINCT FROM previous_owner AND NEW.owner_user_id IS DISTINCT FROM (SELECT owner_id FROM public.technology_access_state WHERE item_id=NEW.item_id) THEN RAISE EXCEPTION 'use_technology_owner_assignment'; END IF;
   IF NEW.last_reviewed IS DISTINCT FROM (CASE WHEN TG_OP='UPDATE' THEN OLD.last_reviewed ELSE NULL END) THEN
     IF NOT EXISTS(SELECT 1 FROM public.technology_review_receipts WHERE item_id=NEW.item_id AND actor=auth.uid() AND transaction_id=txid_current() AND completed_on=NEW.last_reviewed) THEN RAISE EXCEPTION 'invalid_review_completion'; END IF;
   END IF;
   changed:=TG_OP='INSERT';
   IF TG_OP='UPDATE' THEN changed:=NEW.next_review IS DISTINCT FROM OLD.next_review OR NEW.last_reviewed IS DISTINCT FROM OLD.last_reviewed; END IF;
   IF changed AND NOT (TG_OP='INSERT' AND NEW.last_reviewed IS NULL AND NEW.next_review::text IS NOT DISTINCT FROM (SELECT nullif(data->>'nextReviewDate','') FROM public.radar_items WHERE id=NEW.item_id)) THEN PERFORM public.technology_validate_review(NEW.item_id,NEW.next_review,NEW.last_reviewed); END IF;
 ELSE
   changed:=TG_OP='INSERT';
   IF TG_OP='UPDATE' THEN changed:=NEW.next_review_date IS DISTINCT FROM OLD.next_review_date OR NEW.item_id IS DISTINCT FROM OLD.item_id; END IF;
   IF changed THEN PERFORM public.technology_validate_review(NEW.item_id,NEW.next_review_date); END IF;
 END IF;
 RETURN NEW;
END $function$
;

CREATE OR REPLACE FUNCTION public.technology_security_allowed(_uid uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
 SELECT public.is_role_holder(_uid) AND (public.is_active_admin(_uid) OR
 EXISTS(SELECT 1 FROM public.technology_cybersecurity_grants WHERE user_id=_uid))
$function$
;

CREATE OR REPLACE FUNCTION public.technology_validate_review(_item text, _date date, _completed date DEFAULT NULL::date)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE base date:=coalesce(_completed,public.technology_review_baseline(_item));
BEGIN
 IF _date IS NULL THEN RETURN; END IF;
 IF base > current_date THEN RAISE EXCEPTION 'invalid_review_baseline'; END IF;
 IF base IS NULL THEN RAISE EXCEPTION 'review_baseline_missing' USING ERRCODE='23514'; END IF;
 IF _date > (base+interval '6 months')::date THEN RAISE EXCEPTION 'review_exceeds_six_months' USING ERRCODE='23514'; END IF;
END $function$
;

CREATE OR REPLACE FUNCTION public.unmet_search_dismiss(_query text, _reason text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE q text := public.search_query_normalize(_query); why text := nullif(btrim(coalesce(_reason,'')),'');
BEGIN
 PERFORM public.insights_require_admin();
 IF NOT public.feature_allowed('unmet_searches', auth.uid()) THEN RAISE EXCEPTION 'feature_disabled' USING ERRCODE='42501'; END IF;
 IF q IS NULL THEN RAISE EXCEPTION 'invalid_query'; END IF;
 IF why IS NOT NULL AND length(why) > 300 THEN RAISE EXCEPTION 'invalid_reason'; END IF;
 INSERT INTO public.radar_search_miss_dismissals(query_norm,dismissed_by,reason) VALUES (q,auth.uid(),why)
 ON CONFLICT (query_norm) DO NOTHING;
 PERFORM public.audit_record(auth.uid(),'search.dismiss','unmet_searches','success',left('query: '||q||coalesce(' — '||why,''),1000));
END $function$
;

CREATE OR REPLACE FUNCTION public.unmet_search_restore(_query text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE q text := public.search_query_normalize(_query);
BEGIN
 PERFORM public.insights_require_admin();
 IF NOT public.feature_allowed('unmet_searches', auth.uid()) THEN RAISE EXCEPTION 'feature_disabled' USING ERRCODE='42501'; END IF;
 IF q IS NULL THEN RAISE EXCEPTION 'invalid_query'; END IF;
 DELETE FROM public.radar_search_miss_dismissals WHERE query_norm=q;
 PERFORM public.audit_record(auth.uid(),'search.restore','unmet_searches','success',left('query: '||q,1000));
END $function$
;

CREATE OR REPLACE FUNCTION public.unmet_searches_report(_days integer, _show_all boolean DEFAULT false, _include_dismissed boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE result jsonb; min_visitors integer := CASE WHEN coalesce(_show_all,false) THEN 1 ELSE 2 END;
BEGIN
 PERFORM public.insights_require_admin();
 IF NOT public.feature_allowed('unmet_searches', auth.uid()) THEN RAISE EXCEPTION 'feature_disabled' USING ERRCODE='42501'; END IF;
 IF _days IS NULL OR _days NOT IN (7,30,90) THEN RAISE EXCEPTION 'invalid_period'; END IF;
 WITH agg AS (
  SELECT m.query_norm AS q, sum(m.hits)::int AS searches, count(DISTINCT (m.day, m.visitor))::int AS visitors,
   max(m.last_at) AS last_at, (d.query_norm IS NOT NULL) AS dismissed
  FROM public.radar_search_misses m LEFT JOIN public.radar_search_miss_dismissals d ON d.query_norm=m.query_norm
  WHERE m.day > (now() AT TIME ZONE 'utc')::date - _days
  GROUP BY m.query_norm, d.query_norm
 ), shown AS (
  SELECT * FROM agg WHERE visitors >= min_visitors AND (coalesce(_include_dismissed,false) OR NOT dismissed)
  ORDER BY visitors DESC, searches DESC, q LIMIT 500
 )
 SELECT jsonb_build_object(
  'rows', coalesce((SELECT jsonb_agg(jsonb_build_object('query',q,'searches',searches,'visitors',visitors,'lastSearched',last_at,'dismissed',dismissed) ORDER BY visitors DESC, searches DESC, q) FROM shown),'[]'::jsonb),
  'total', (SELECT count(*) FROM agg WHERE visitors >= 2 AND NOT dismissed),
  'suppressed', (SELECT count(*) FROM agg WHERE visitors < min_visitors AND NOT dismissed),
  'dismissed', (SELECT count(*) FROM agg WHERE dismissed)) INTO result;
 RETURN result;
END $function$
;

CREATE OR REPLACE FUNCTION public.webhook_assessment_enqueue()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE snapshot jsonb;
BEGIN
  IF NOT public.feature_enabled('webhooks') OR NOT EXISTS (SELECT 1 FROM public.webhook_channels WHERE enabled) THEN RETURN NEW; END IF;
  IF NEW.status <> 'approved' OR OLD.status IS NOT DISTINCT FROM NEW.status THEN RETURN NEW; END IF;
  IF auth.uid() IS NOT NULL AND NOT public.has_role(auth.uid(), 'admin') THEN RETURN NEW; END IF;
  SELECT data INTO snapshot FROM public.radar_items WHERE id = NEW.item_id;
  INSERT INTO public.team_webhook_queue(item_id,to_ring,event,item_snapshot)
  VALUES(NEW.item_id,coalesce(snapshot->>'ring','unknown'),'assessment_approved',snapshot);
  RETURN NEW;
END $function$
;

CREATE OR REPLACE FUNCTION public.webhook_claim_batch(_limit integer DEFAULT 20)
 RETURNS SETOF team_webhook_queue
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  RETURN QUERY
  UPDATE public.team_webhook_queue q SET claimed_until = now() + interval '5 minutes'
  WHERE q.id IN (
    SELECT id FROM public.team_webhook_queue
    WHERE sent_at IS NULL AND (claimed_until IS NULL OR claimed_until < now())
      AND coalesce(last_error, '') NOT IN ('dead', 'discarded')
    ORDER BY id LIMIT greatest(1, least(coalesce(_limit, 20), 100))
    FOR UPDATE SKIP LOCKED)
  RETURNING q.*;
END $function$
;

CREATE OR REPLACE FUNCTION public.webhook_committee_enqueue()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE a record;
BEGIN
 IF NEW.status <> 'finalized' OR OLD.status = 'finalized' THEN RETURN NEW; END IF;
 IF NOT public.webhook_wants('committee_decision') THEN RETURN NEW; END IF;
 FOR a IN SELECT ai.id, ai.item_id, ai.title, ai.outcome, ai.from_ring, ai.to_ring, p.data->>'name' AS item_name
   FROM public.committee_agenda_items ai LEFT JOIN public.radar_items_public p ON p.id = ai.item_id
   WHERE ai.meeting_id = NEW.id AND ai.outcome IS NOT NULL ORDER BY ai.sort LOOP
  INSERT INTO public.team_webhook_queue(item_id,from_ring,to_ring,event,summary)
  VALUES (coalesce(a.item_id,''), a.from_ring, coalesce(a.to_ring,''), 'committee_decision',
   jsonb_strip_nulls(jsonb_build_object('name', left(coalesce(a.item_name, a.title, ''),150), 'outcome', a.outcome,
    'decidedBy', 'committee')));
 END LOOP;
 RETURN NEW;
END $function$
;

CREATE OR REPLACE FUNCTION public.webhook_evaluation_enqueue()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE n integer;
BEGIN
 IF coalesce((NEW.result->>'recipients')::int,0) = 0 OR NOT public.webhook_wants('evaluation_summary') THEN RETURN NEW; END IF;
 SELECT count(DISTINCT i->>'id') INTO n FROM public.notification_outbox o, jsonb_array_elements(coalesce(o.payload->'evaluation_items','[]'::jsonb)) i
  WHERE o.event_key LIKE 'evaluation:'||NEW.month||':%';
 INSERT INTO public.team_webhook_queue(item_id,to_ring,event,summary)
 VALUES ('', '', 'evaluation_summary', jsonb_build_object('month', NEW.month, 'items', coalesce(n,0)));
 RETURN NEW;
END $function$
;

CREATE OR REPLACE FUNCTION public.webhook_request_enqueue()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE ev text; outcome text;
BEGIN
 IF TG_OP = 'INSERT' THEN ev := 'request_submitted';
 ELSIF NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('approved','rejected','needs_info') AND OLD.status IN ('pending','needs_info') THEN
  ev := 'request_decided'; outcome := CASE NEW.status WHEN 'needs_info' THEN 'changes_requested' ELSE NEW.status END;
 ELSE RETURN NEW; END IF;
 IF NOT public.webhook_wants(ev) THEN RETURN NEW; END IF;
 INSERT INTO public.team_webhook_queue(item_id,from_ring,to_ring,event,request_id,summary)
 VALUES (coalesce(NEW.item_id,''), NEW.payload->>'fromRing', coalesce(NEW.payload->>'ring',''), ev, NEW.id,
  jsonb_strip_nulls(jsonb_build_object('name', left(coalesce(NEW.payload->>'name',''),150), 'kind', NEW.kind,
   'quadrant', left(NEW.payload->>'quadrant',150), 'outcome', outcome,
   'decidedBy', CASE WHEN ev='request_decided' THEN CASE WHEN coalesce(NEW.conversation->-1->>'source','')='committee' THEN 'committee' ELSE 'admin' END END)));
 RETURN NEW;
END $function$
;

CREATE OR REPLACE FUNCTION public.webhook_retry_dead(_queue_id bigint)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE n integer;
BEGIN
 PERFORM public.feature_require_operation('webhooks');
  IF auth.uid() IS NULL OR NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
  UPDATE public.webhook_deliveries SET status='failed', attempts=0, next_attempt_at=NULL WHERE queue_id=_queue_id AND status='dead';
  GET DIAGNOSTICS n = ROW_COUNT;
  UPDATE public.team_webhook_queue SET last_error=NULL, claimed_until=NULL WHERE id=_queue_id AND sent_at IS NULL;
  INSERT INTO public.admin_activity(user_id, action, target, details) VALUES (auth.uid(), 'webhook.retry_dead', _queue_id::text, 'deliveries=' || n);
  RETURN n;
END $function$
;

CREATE OR REPLACE FUNCTION public.webhook_wants(_event text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
 SELECT public.feature_enabled('webhooks') AND EXISTS (
  SELECT 1 FROM public.webhook_channels c WHERE c.enabled AND _event = ANY(c.events)
   AND (c.kind <> 'teams' OR (c.test_status = 'ok' AND public.feature_enabled('teams_notifications'))))
$function$
;

CREATE OR REPLACE FUNCTION public.weekly_preference_feature_gate()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$ BEGIN IF NEW.weekly_digest AND (TG_OP='INSERT' OR NEW.weekly_digest IS DISTINCT FROM OLD.weekly_digest) THEN PERFORM public.feature_require_operation('weekly_digest'); END IF; RETURN NEW; END $function$
;

ALTER SEQUENCE public.notification_outbox_id_seq OWNED BY public.notification_outbox.id;

ALTER SEQUENCE public.notifications_id_seq OWNED BY public.notifications.id;

ALTER SEQUENCE public.review_cycle_policy_id_seq OWNED BY public.review_cycle_policy.id;

ALTER SEQUENCE public.review_events_id_seq OWNED BY public.review_events.id;

ALTER SEQUENCE public.team_webhook_queue_id_seq OWNED BY public.team_webhook_queue.id;

ALTER TABLE ONLY public.admin_activity ADD CONSTRAINT admin_activity_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.admin_bootstrap ADD CONSTRAINT admin_bootstrap_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.admin_change_reviews ADD CONSTRAINT admin_change_reviews_pkey PRIMARY KEY (activity_id);

ALTER TABLE ONLY public.admin_credential_requests ADD CONSTRAINT admin_credential_requests_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.ai_account_blocks ADD CONSTRAINT ai_account_blocks_pkey PRIMARY KEY (user_id);

ALTER TABLE ONLY public.ai_block_history ADD CONSTRAINT ai_block_history_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.ai_budget_settings ADD CONSTRAINT ai_budget_settings_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.ai_model_prices ADD CONSTRAINT ai_model_prices_pkey PRIMARY KEY (model);

ALTER TABLE ONLY public.ai_price_versions ADD CONSTRAINT ai_price_versions_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.ai_provider_settings ADD CONSTRAINT ai_provider_settings_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.ai_security_events ADD CONSTRAINT ai_security_events_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.ai_suggestion_requests ADD CONSTRAINT ai_suggestion_requests_pkey PRIMARY KEY (suggestion_id, item_key);

ALTER TABLE ONLY public.ai_suggestions ADD CONSTRAINT ai_suggestions_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.ai_trends_requests ADD CONSTRAINT ai_trends_requests_pkey PRIMARY KEY (request_key);

ALTER TABLE ONLY public.ai_trends_state ADD CONSTRAINT ai_trends_state_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.ai_usage ADD CONSTRAINT ai_usage_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.ai_usage_blocked ADD CONSTRAINT ai_usage_blocked_pkey PRIMARY KEY (day, code);

ALTER TABLE ONLY public.api_keys ADD CONSTRAINT api_keys_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.api_rate_limits ADD CONSTRAINT api_rate_limits_pkey PRIMARY KEY (client_hash, endpoint, window_start);

ALTER TABLE ONLY public.assessment_criteria ADD CONSTRAINT assessment_criteria_pkey PRIMARY KEY (key);

ALTER TABLE ONLY public.assistant_logs ADD CONSTRAINT assistant_logs_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.committee_actions ADD CONSTRAINT committee_actions_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.committee_agenda_items ADD CONSTRAINT committee_agenda_items_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.committee_attendance ADD CONSTRAINT committee_attendance_pkey PRIMARY KEY (meeting_id, member_id);

ALTER TABLE ONLY public.committee_circulations ADD CONSTRAINT committee_circulations_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.committee_comments ADD CONSTRAINT committee_comments_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.committee_managers ADD CONSTRAINT committee_managers_pkey PRIMARY KEY (user_id);

ALTER TABLE ONLY public.committee_meetings ADD CONSTRAINT committee_meetings_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.committee_members ADD CONSTRAINT committee_members_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.committee_minutes ADD CONSTRAINT committee_minutes_pkey PRIMARY KEY (meeting_id);

ALTER TABLE ONLY public.committee_pack_emails ADD CONSTRAINT committee_pack_emails_pkey PRIMARY KEY (meeting_id, meets_on);

ALTER TABLE ONLY public.committee_recusals ADD CONSTRAINT committee_recusals_pkey PRIMARY KEY (agenda_item_id, member_id);

ALTER TABLE ONLY public.committee_settings ADD CONSTRAINT committee_settings_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.committee_votes ADD CONSTRAINT committee_votes_pkey PRIMARY KEY (agenda_item_id, member_id);

ALTER TABLE ONLY public.demo_snapshots ADD CONSTRAINT demo_snapshots_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.dependency_advisories ADD CONSTRAINT dependency_advisories_pkey PRIMARY KEY (fingerprint);

ALTER TABLE ONLY public.dependency_ingest_nonces ADD CONSTRAINT dependency_ingest_nonces_pkey PRIMARY KEY (nonce);

ALTER TABLE ONLY public.dependency_monitor_settings ADD CONSTRAINT dependency_monitor_settings_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.dependency_scan_reports ADD CONSTRAINT dependency_scan_reports_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.digest_email_sends ADD CONSTRAINT digest_email_sends_pkey PRIMARY KEY (user_id, week);

ALTER TABLE ONLY public.editor_quadrants ADD CONSTRAINT editor_quadrants_pkey PRIMARY KEY (user_id, quadrant);

ALTER TABLE ONLY public.email_server_settings ADD CONSTRAINT email_server_settings_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.evaluation_reminder_email_sends ADD CONSTRAINT evaluation_reminder_email_sends_pkey PRIMARY KEY (user_id, month);

ALTER TABLE ONLY public.evaluation_reminder_runs ADD CONSTRAINT evaluation_reminder_runs_pkey PRIMARY KEY (month);

ALTER TABLE ONLY public.evaluation_reminder_settings ADD CONSTRAINT evaluation_reminder_settings_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.external_references ADD CONSTRAINT external_references_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.feature_flag_events ADD CONSTRAINT feature_flag_events_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.feature_flags ADD CONSTRAINT feature_flags_pkey PRIMARY KEY (key);

ALTER TABLE ONLY public.feature_registry ADD CONSTRAINT feature_registry_pkey PRIMARY KEY (key);

ALTER TABLE ONLY public.governance_policy ADD CONSTRAINT governance_policy_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.integration_connectors ADD CONSTRAINT integration_connectors_pkey PRIMARY KEY (key);

ALTER TABLE ONLY public.item_comments ADD CONSTRAINT item_comments_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.notification_outbox ADD CONSTRAINT notification_outbox_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.notification_preferences ADD CONSTRAINT notification_preferences_pkey PRIMARY KEY (user_id);

ALTER TABLE ONLY public.notifications ADD CONSTRAINT notifications_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.ops_error_daily ADD CONSTRAINT ops_error_daily_pkey PRIMARY KEY (group_id, day);

ALTER TABLE ONLY public.ops_error_groups ADD CONSTRAINT ops_error_groups_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.ops_health_checks ADD CONSTRAINT ops_health_checks_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.ops_incidents ADD CONSTRAINT ops_incidents_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.ops_service_state ADD CONSTRAINT ops_service_state_pkey PRIMARY KEY (service);

ALTER TABLE ONLY public.ops_services ADD CONSTRAINT ops_services_pkey PRIMARY KEY (key);

ALTER TABLE ONLY public.perm_audit ADD CONSTRAINT perm_audit_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.perm_group_members ADD CONSTRAINT perm_group_members_pkey PRIMARY KEY (group_id, user_id);

ALTER TABLE ONLY public.perm_group_quadrants ADD CONSTRAINT perm_group_quadrants_pkey PRIMARY KEY (group_id, quadrant_id);

ALTER TABLE ONLY public.perm_group_technologies ADD CONSTRAINT perm_group_technologies_pkey PRIMARY KEY (group_id, item_id);

ALTER TABLE ONLY public.perm_groups ADD CONSTRAINT perm_groups_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.perm_service_grants ADD CONSTRAINT perm_service_grants_pkey PRIMARY KEY (subject_type, subject_id, service_key);

ALTER TABLE ONLY public.perm_services ADD CONSTRAINT perm_services_pkey PRIMARY KEY (key);

ALTER TABLE ONLY public.perm_user_quadrants ADD CONSTRAINT perm_user_quadrants_pkey PRIMARY KEY (user_id, quadrant_id);

ALTER TABLE ONLY public.perm_user_technologies ADD CONSTRAINT perm_user_technologies_pkey PRIMARY KEY (user_id, item_id);

ALTER TABLE ONLY public.radar_analytics_salt ADD CONSTRAINT radar_analytics_salt_pkey PRIMARY KEY (day);

ALTER TABLE ONLY public.radar_change_events ADD CONSTRAINT radar_change_events_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.radar_config ADD CONSTRAINT radar_config_pkey PRIMARY KEY (key);

ALTER TABLE ONLY public.radar_current_publication ADD CONSTRAINT radar_current_publication_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.radar_event_daily ADD CONSTRAINT radar_event_daily_pkey PRIMARY KEY (day);

ALTER TABLE ONLY public.radar_event_hourly ADD CONSTRAINT radar_event_hourly_pkey PRIMARY KEY (hour);

ALTER TABLE ONLY public.radar_event_limits ADD CONSTRAINT radar_event_limits_pkey PRIMARY KEY (fingerprint, window_start);

ALTER TABLE ONLY public.radar_event_visitors ADD CONSTRAINT radar_event_visitors_pkey PRIMARY KEY (day, fingerprint);

ALTER TABLE ONLY public.radar_events ADD CONSTRAINT radar_events_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.radar_item_daily ADD CONSTRAINT radar_item_daily_pkey PRIMARY KEY (day, item_id);

ALTER TABLE ONLY public.radar_items ADD CONSTRAINT radar_items_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.radar_items_public ADD CONSTRAINT radar_items_public_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.radar_publication_items ADD CONSTRAINT radar_publication_items_pkey PRIMARY KEY (publication_id, item_id);

ALTER TABLE ONLY public.radar_publications ADD CONSTRAINT radar_publications_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.radar_publish_policy ADD CONSTRAINT radar_publish_policy_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.radar_replace_ops ADD CONSTRAINT radar_replace_ops_pkey PRIMARY KEY (idempotency_key);

ALTER TABLE ONLY public.radar_search_miss_dismissals ADD CONSTRAINT radar_search_miss_dismissals_pkey PRIMARY KEY (query_norm);

ALTER TABLE ONLY public.radar_search_misses ADD CONSTRAINT radar_search_misses_pkey PRIMARY KEY (day, query_norm, visitor);

ALTER TABLE ONLY public.radar_snapshots ADD CONSTRAINT radar_snapshots_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.request_assignments ADD CONSTRAINT request_assignments_pkey PRIMARY KEY (request_id, stage);

ALTER TABLE ONLY public.request_decisions ADD CONSTRAINT request_decisions_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.request_review_marks ADD CONSTRAINT request_review_marks_pkey PRIMARY KEY (request_id, round);

ALTER TABLE ONLY public.request_tracking_settings ADD CONSTRAINT request_tracking_settings_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.request_update_email_sends ADD CONSTRAINT request_update_email_sends_pkey PRIMARY KEY (request_id, stage_key, user_id);

ALTER TABLE ONLY public.review_cycle_policy ADD CONSTRAINT review_cycle_policy_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.review_events ADD CONSTRAINT review_events_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.saved_views ADD CONSTRAINT saved_views_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.security_events ADD CONSTRAINT security_events_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.security_events_archive ADD CONSTRAINT security_events_archive_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.security_setting_reviews ADD CONSTRAINT security_setting_reviews_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.security_viewers ADD CONSTRAINT security_viewers_pkey PRIMARY KEY (user_id);

ALTER TABLE ONLY public.team_usage ADD CONSTRAINT team_usage_pkey PRIMARY KEY (team_id, item_id);

ALTER TABLE ONLY public.team_usage_events ADD CONSTRAINT team_usage_events_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.team_webhook_queue ADD CONSTRAINT team_webhook_queue_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.team_webhooks ADD CONSTRAINT team_webhooks_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.teams ADD CONSTRAINT teams_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.tech_assessment_events ADD CONSTRAINT tech_assessment_events_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.tech_assessment_scores ADD CONSTRAINT tech_assessment_scores_pkey PRIMARY KEY (assessment_id, criterion_key);

ALTER TABLE ONLY public.tech_assessments ADD CONSTRAINT tech_assessments_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.tech_feedback ADD CONSTRAINT tech_feedback_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.tech_feedback_salt ADD CONSTRAINT tech_feedback_salt_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.tech_feedback_settings ADD CONSTRAINT tech_feedback_settings_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.tech_feedback_summary_runs ADD CONSTRAINT tech_feedback_summary_runs_pkey PRIMARY KEY (month);

ALTER TABLE ONLY public.technology_access_state ADD CONSTRAINT technology_access_state_pkey PRIMARY KEY (item_id);

ALTER TABLE ONLY public.technology_cybersecurity_grants ADD CONSTRAINT technology_cybersecurity_grants_pkey PRIMARY KEY (user_id);

ALTER TABLE ONLY public.technology_requests ADD CONSTRAINT technology_requests_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.technology_review_receipts ADD CONSTRAINT technology_review_receipts_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.technology_stewardship ADD CONSTRAINT technology_stewardship_pkey PRIMARY KEY (item_id);

ALTER TABLE ONLY public.user_follows ADD CONSTRAINT user_follows_pkey PRIMARY KEY (user_id);

ALTER TABLE ONLY public.user_roles ADD CONSTRAINT user_roles_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.webhook_channels ADD CONSTRAINT webhook_channels_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.webhook_deliveries ADD CONSTRAINT webhook_deliveries_pkey PRIMARY KEY (queue_id, channel_id);

ALTER TABLE ONLY public.ai_price_versions ADD CONSTRAINT ai_price_versions_model_effective_at_key UNIQUE (model, effective_at);

ALTER TABLE ONLY public.ai_usage ADD CONSTRAINT ai_usage_user_id_request_key_key UNIQUE (user_id, request_key);

ALTER TABLE ONLY public.api_keys ADD CONSTRAINT api_keys_key_hash_key UNIQUE (key_hash);

ALTER TABLE ONLY public.dependency_scan_reports ADD CONSTRAINT dependency_scan_reports_repository_run_id_run_attempt_key UNIQUE (repository, run_id, run_attempt);

ALTER TABLE ONLY public.external_references ADD CONSTRAINT external_references_item_id_provider_url_key UNIQUE (item_id, provider, url);

ALTER TABLE ONLY public.notification_outbox ADD CONSTRAINT notification_outbox_event_key_key UNIQUE (event_key);

ALTER TABLE ONLY public.notifications ADD CONSTRAINT notifications_user_id_dedupe_key_key UNIQUE (user_id, dedupe_key);

ALTER TABLE ONLY public.ops_error_groups ADD CONSTRAINT ops_error_groups_fingerprint_key UNIQUE (fingerprint);

ALTER TABLE ONLY public.perm_groups ADD CONSTRAINT perm_groups_name_key UNIQUE (name);

ALTER TABLE ONLY public.radar_publications ADD CONSTRAINT radar_publications_edition_key UNIQUE (edition);

ALTER TABLE ONLY public.review_cycle_policy ADD CONSTRAINT review_cycle_policy_ring_criticality_key UNIQUE (ring, criticality);

ALTER TABLE ONLY public.team_webhook_queue ADD CONSTRAINT team_webhook_queue_change_event_id_key UNIQUE (change_event_id);

ALTER TABLE ONLY public.user_roles ADD CONSTRAINT user_roles_user_id_role_key UNIQUE (user_id, role);

ALTER TABLE ONLY public.admin_activity ADD CONSTRAINT admin_activity_client_untrusted_chk CHECK (((source <> 'client'::text) OR (trusted = false)));

ALTER TABLE ONLY public.admin_activity ADD CONSTRAINT admin_activity_outcome_chk CHECK ((outcome = ANY (ARRAY['success'::text, 'denied'::text, 'failed'::text])));

ALTER TABLE ONLY public.admin_activity ADD CONSTRAINT admin_activity_source_chk CHECK ((source = ANY (ARRAY['database'::text, 'server'::text, 'client'::text])));

ALTER TABLE ONLY public.admin_bootstrap ADD CONSTRAINT admin_bootstrap_id_check CHECK ((id = 1));

ALTER TABLE ONLY public.admin_change_reviews ADD CONSTRAINT admin_change_reviews_note_check CHECK (((note IS NULL) OR (length(note) <= 500)));

ALTER TABLE ONLY public.admin_change_reviews ADD CONSTRAINT admin_change_reviews_verdict_check CHECK ((verdict = ANY (ARRAY['approved'::text, 'flagged'::text])));

ALTER TABLE ONLY public.admin_credential_requests ADD CONSTRAINT admin_credential_requests_action_check CHECK ((action = ANY (ARRAY['email'::text, 'password'::text])));

ALTER TABLE ONLY public.admin_credential_requests ADD CONSTRAINT admin_credential_requests_check CHECK (((action = 'email'::text) = (new_email IS NOT NULL)));

ALTER TABLE ONLY public.admin_credential_requests ADD CONSTRAINT admin_credential_requests_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text, 'expired'::text])));

ALTER TABLE ONLY public.ai_budget_settings ADD CONSTRAINT ai_budget_settings_alert_pct_check CHECK (((alert_pct >= 10) AND (alert_pct <= 100)));

ALTER TABLE ONLY public.ai_budget_settings ADD CONSTRAINT ai_budget_settings_breaker_cooldown_s_check CHECK (((breaker_cooldown_s >= 10) AND (breaker_cooldown_s <= 3600)));

ALTER TABLE ONLY public.ai_budget_settings ADD CONSTRAINT ai_budget_settings_breaker_failures_check CHECK (((breaker_failures >= 1) AND (breaker_failures <= 100)));

ALTER TABLE ONLY public.ai_budget_settings ADD CONSTRAINT ai_budget_settings_id_check CHECK ((id = 1));

ALTER TABLE ONLY public.ai_budget_settings ADD CONSTRAINT ai_budget_settings_max_input_chars_check CHECK (((max_input_chars >= 500) AND (max_input_chars <= 100000)));

ALTER TABLE ONLY public.ai_budget_settings ADD CONSTRAINT ai_budget_settings_max_output_tokens_check CHECK (((max_output_tokens >= 50) AND (max_output_tokens <= 4000)));

ALTER TABLE ONLY public.ai_budget_settings ADD CONSTRAINT ai_budget_settings_org_concurrent_check CHECK (((org_concurrent >= 1) AND (org_concurrent <= 200)));

ALTER TABLE ONLY public.ai_budget_settings ADD CONSTRAINT ai_budget_settings_org_daily_check CHECK (((org_daily >= 1) AND (org_daily <= 1000000)));

ALTER TABLE ONLY public.ai_budget_settings ADD CONSTRAINT ai_budget_settings_org_monthly_check CHECK (((org_monthly >= 1) AND (org_monthly <= 10000000)));

ALTER TABLE ONLY public.ai_budget_settings ADD CONSTRAINT ai_budget_settings_org_monthly_usd_check CHECK ((org_monthly_usd >= (0)::numeric));

ALTER TABLE ONLY public.ai_budget_settings ADD CONSTRAINT ai_budget_settings_timeout_ms_check CHECK (((timeout_ms >= 3000) AND (timeout_ms <= 120000)));

ALTER TABLE ONLY public.ai_budget_settings ADD CONSTRAINT ai_budget_settings_user_concurrent_check CHECK (((user_concurrent >= 1) AND (user_concurrent <= 10)));

ALTER TABLE ONLY public.ai_budget_settings ADD CONSTRAINT ai_budget_settings_user_daily_check CHECK (((user_daily >= 1) AND (user_daily <= 100000)));

ALTER TABLE ONLY public.ai_budget_settings ADD CONSTRAINT ai_budget_settings_user_monthly_check CHECK (((user_monthly >= 1) AND (user_monthly <= 1000000)));

ALTER TABLE ONLY public.ai_budget_settings ADD CONSTRAINT ai_budget_settings_user_per_minute_check CHECK (((user_per_minute >= 1) AND (user_per_minute <= 120)));

ALTER TABLE ONLY public.ai_model_prices ADD CONSTRAINT ai_model_prices_input_usd_per_mtok_check CHECK (((input_usd_per_mtok >= (0)::numeric) AND (input_usd_per_mtok <= (1000)::numeric)));

ALTER TABLE ONLY public.ai_model_prices ADD CONSTRAINT ai_model_prices_model_check CHECK (((length(model) >= 1) AND (length(model) <= 200)));

ALTER TABLE ONLY public.ai_model_prices ADD CONSTRAINT ai_model_prices_output_usd_per_mtok_check CHECK (((output_usd_per_mtok >= (0)::numeric) AND (output_usd_per_mtok <= (1000)::numeric)));

ALTER TABLE ONLY public.ai_price_versions ADD CONSTRAINT ai_price_versions_input_usd_per_mtok_check CHECK (((input_usd_per_mtok >= (0)::numeric) AND (input_usd_per_mtok <= (1000)::numeric)));

ALTER TABLE ONLY public.ai_price_versions ADD CONSTRAINT ai_price_versions_model_check CHECK (((length(model) >= 1) AND (length(model) <= 200)));

ALTER TABLE ONLY public.ai_price_versions ADD CONSTRAINT ai_price_versions_output_usd_per_mtok_check CHECK (((output_usd_per_mtok >= (0)::numeric) AND (output_usd_per_mtok <= (1000)::numeric)));

ALTER TABLE ONLY public.ai_price_versions ADD CONSTRAINT ai_price_versions_reason_check CHECK (((length(reason) >= 5) AND (length(reason) <= 1000)));

ALTER TABLE ONLY public.ai_provider_settings ADD CONSTRAINT ai_provider_settings_id_check CHECK ((id = 1));

ALTER TABLE ONLY public.ai_provider_settings ADD CONSTRAINT ai_provider_settings_no_stored_key CHECK (((api_key IS NULL) OR (api_key = ''::text)));

ALTER TABLE ONLY public.ai_security_events ADD CONSTRAINT ai_security_events_confidence_check CHECK ((confidence = ANY (ARRAY['high'::text, 'low'::text])));

ALTER TABLE ONLY public.ai_suggestion_requests ADD CONSTRAINT ai_suggestion_requests_item_key_check CHECK (((char_length(item_key) >= 1) AND (char_length(item_key) <= 300)));

ALTER TABLE ONLY public.ai_suggestions ADD CONSTRAINT ai_suggestions_content_check CHECK (((jsonb_typeof(content) = 'object'::text) AND (pg_column_size(content) < 32000)));

ALTER TABLE ONLY public.ai_suggestions ADD CONSTRAINT ai_suggestions_item_status_check CHECK (((jsonb_typeof(item_status) = 'object'::text) AND (pg_column_size(item_status) < 32000)));

ALTER TABLE ONLY public.ai_suggestions ADD CONSTRAINT ai_suggestions_kind_check CHECK ((kind = ANY (ARRAY['explain'::text, 'edition_summary'::text, 'stale_reviews'::text, 'missing_criteria'::text, 'ring_recommendation'::text, 'monthly_candidates'::text, 'monthly_ring_review'::text])));

ALTER TABLE ONLY public.ai_suggestions ADD CONSTRAINT ai_suggestions_lang_check CHECK ((lang = ANY (ARRAY['en'::text, 'ar'::text])));

ALTER TABLE ONLY public.ai_suggestions ADD CONSTRAINT ai_suggestions_period_check CHECK (((period IS NULL) OR (period ~ '^\d{4}-\d{2}$'::text)));

ALTER TABLE ONLY public.ai_suggestions ADD CONSTRAINT ai_suggestions_review_note_check CHECK ((char_length(review_note) <= 1000));

ALTER TABLE ONLY public.ai_suggestions ADD CONSTRAINT ai_suggestions_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'accepted'::text, 'dismissed'::text])));

ALTER TABLE ONLY public.ai_trends_state ADD CONSTRAINT ai_trends_state_id_check CHECK ((id = 1));

ALTER TABLE ONLY public.ai_usage ADD CONSTRAINT ai_usage_call_count_check CHECK (((call_count IS NULL) OR ((call_count >= 0) AND (call_count <= 1000))));

ALTER TABLE ONLY public.ai_usage ADD CONSTRAINT ai_usage_cost_basis_check CHECK ((cost_basis = ANY (ARRAY['legacy'::text, 'actual'::text, 'estimated'::text, 'unknown'::text])));

ALTER TABLE ONLY public.ai_usage ADD CONSTRAINT ai_usage_kind_check CHECK ((kind = ANY (ARRAY['assistant'::text, 'classify'::text])));

ALTER TABLE ONLY public.ai_usage ADD CONSTRAINT ai_usage_model_check CHECK (((model IS NULL) OR ((length(model) >= 1) AND (length(model) <= 200))));

ALTER TABLE ONLY public.ai_usage ADD CONSTRAINT ai_usage_provider_check CHECK (((provider IS NULL) OR (provider = ANY (ARRAY['groq'::text, 'openrouter'::text, 'openai'::text, 'mistral'::text, 'deepseek'::text, 'together'::text, 'ai_gateway'::text]))));

ALTER TABLE ONLY public.ai_usage ADD CONSTRAINT ai_usage_status_check CHECK ((status = ANY (ARRAY['running'::text, 'ok'::text, 'error'::text, 'timeout'::text, 'cancelled'::text])));

ALTER TABLE ONLY public.api_keys ADD CONSTRAINT api_keys_key_hash_check CHECK ((key_hash ~ '^[0-9a-f]{64}$'::text));

ALTER TABLE ONLY public.api_keys ADD CONSTRAINT api_keys_name_check CHECK (((char_length(btrim(name)) >= 1) AND (char_length(btrim(name)) <= 120)));

ALTER TABLE ONLY public.api_keys ADD CONSTRAINT api_keys_scopes_check CHECK (((cardinality(scopes) > 0) AND (scopes <@ ARRAY['read'::text, 'sync'::text]) AND (array_position(scopes, NULL::text) IS NULL)));

ALTER TABLE ONLY public.assessment_criteria ADD CONSTRAINT assessment_criteria_key_check CHECK ((key ~ '^[a-z][a-z0-9_]{1,40}$'::text));

ALTER TABLE ONLY public.assessment_criteria ADD CONSTRAINT assessment_criteria_name_ar_check CHECK (((length(name_ar) >= 2) AND (length(name_ar) <= 120)));

ALTER TABLE ONLY public.assessment_criteria ADD CONSTRAINT assessment_criteria_name_en_check CHECK (((length(name_en) >= 2) AND (length(name_en) <= 120)));

ALTER TABLE ONLY public.assessment_criteria ADD CONSTRAINT assessment_criteria_weight_check CHECK (((weight >= 0) AND (weight <= 100)));

ALTER TABLE ONLY public.assistant_logs ADD CONSTRAINT assistant_logs_rating_check CHECK ((rating = ANY (ARRAY['-1'::integer, 1])));

ALTER TABLE ONLY public.committee_actions ADD CONSTRAINT committee_actions_description_check CHECK (((length(btrim(description)) >= 1) AND (length(btrim(description)) <= 500)));

ALTER TABLE ONLY public.committee_actions ADD CONSTRAINT committee_actions_owner_name_check CHECK ((length(owner_name) <= 120));

ALTER TABLE ONLY public.committee_actions ADD CONSTRAINT committee_actions_status_check CHECK ((status = ANY (ARRAY['open'::text, 'in_progress'::text, 'done'::text])));

ALTER TABLE ONLY public.committee_agenda_items ADD CONSTRAINT committee_agenda_items_attachments_check CHECK (((jsonb_typeof(attachments) = 'array'::text) AND (jsonb_array_length(attachments) <= 10)));

ALTER TABLE ONLY public.committee_agenda_items ADD CONSTRAINT committee_agenda_items_decision_check CHECK ((decision = ANY (ARRAY['add'::text, 'remove'::text, 'move'::text, 'no_change'::text, 'defer'::text])));

ALTER TABLE ONLY public.committee_agenda_items ADD CONSTRAINT committee_agenda_items_outcome_check CHECK ((outcome = ANY (ARRAY['approved'::text, 'rejected'::text, 'deferred'::text, 'changes_requested'::text])));

ALTER TABLE ONLY public.committee_agenda_items ADD CONSTRAINT committee_agenda_items_override_reason_check CHECK (((override_reason IS NULL) OR ((length(btrim(override_reason)) >= 10) AND (length(btrim(override_reason)) <= 2000))));

ALTER TABLE ONLY public.committee_agenda_items ADD CONSTRAINT committee_agenda_items_proposal_check CHECK ((proposal = ANY (ARRAY['add'::text, 'move'::text, 'remove'::text, 'keep'::text])));

ALTER TABLE ONLY public.committee_agenda_items ADD CONSTRAINT committee_agenda_items_proposal_note_check CHECK ((length(proposal_note) <= 2000));

ALTER TABLE ONLY public.committee_agenda_items ADD CONSTRAINT committee_agenda_items_proposal_quadrant_check CHECK ((length(proposal_quadrant) <= 80));

ALTER TABLE ONLY public.committee_agenda_items ADD CONSTRAINT committee_agenda_items_proposal_ring_check CHECK ((proposal_ring = ANY (ARRAY['adopt'::text, 'trial'::text, 'assess'::text, 'hold'::text])));

ALTER TABLE ONLY public.committee_agenda_items ADD CONSTRAINT committee_agenda_items_rationale_check CHECK ((length(rationale) <= 2000));

ALTER TABLE ONLY public.committee_agenda_items ADD CONSTRAINT committee_agenda_items_source_kind_check CHECK ((source_kind = ANY (ARRAY['radar'::text, 'request'::text, 'ai'::text, 'new'::text])));

ALTER TABLE ONLY public.committee_agenda_items ADD CONSTRAINT committee_agenda_items_title_check CHECK (((length(btrim(title)) >= 1) AND (length(btrim(title)) <= 160)));

ALTER TABLE ONLY public.committee_agenda_items ADD CONSTRAINT committee_agenda_items_vote_note_check CHECK ((length(vote_note) <= 500));

ALTER TABLE ONLY public.committee_agenda_items ADD CONSTRAINT committee_agenda_items_vote_result_check CHECK ((vote_result = ANY (ARRAY['passed'::text, 'not_passed'::text, 'no_votes'::text])));

ALTER TABLE ONLY public.committee_attendance ADD CONSTRAINT committee_attendance_status_check CHECK ((status = ANY (ARRAY['invited'::text, 'present'::text, 'absent'::text, 'apologised'::text])));

ALTER TABLE ONLY public.committee_circulations ADD CONSTRAINT committee_circulations_check CHECK ((deadline > opened_at));

ALTER TABLE ONLY public.committee_circulations ADD CONSTRAINT committee_circulations_status_check CHECK ((status = ANY (ARRAY['open'::text, 'decided'::text, 'cancelled'::text])));

ALTER TABLE ONLY public.committee_comments ADD CONSTRAINT committee_comments_author_label_check CHECK ((length(author_label) <= 120));

ALTER TABLE ONLY public.committee_comments ADD CONSTRAINT committee_comments_body_check CHECK (((length(btrim(body)) >= 1) AND (length(btrim(body)) <= 2000)));

ALTER TABLE ONLY public.committee_meetings ADD CONSTRAINT committee_meetings_location_check CHECK ((length(location) <= 300));

ALTER TABLE ONLY public.committee_meetings ADD CONSTRAINT committee_meetings_period_label_check CHECK ((length(period_label) <= 40));

ALTER TABLE ONLY public.committee_meetings ADD CONSTRAINT committee_meetings_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'review'::text, 'held'::text, 'finalized'::text])));

ALTER TABLE ONLY public.committee_meetings ADD CONSTRAINT committee_meetings_summary_check CHECK ((length(summary) <= 4000));

ALTER TABLE ONLY public.committee_meetings ADD CONSTRAINT committee_meetings_title_check CHECK (((length(btrim(title)) >= 1) AND (length(btrim(title)) <= 200)));

ALTER TABLE ONLY public.committee_members ADD CONSTRAINT committee_members_email_check CHECK (((email = ''::text) OR ((length(email) <= 254) AND (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'::text))));

ALTER TABLE ONLY public.committee_members ADD CONSTRAINT committee_members_full_name_check CHECK (((length(btrim(full_name)) >= 1) AND (length(btrim(full_name)) <= 120)));

ALTER TABLE ONLY public.committee_members ADD CONSTRAINT committee_members_job_title_check CHECK ((length(job_title) <= 120));

ALTER TABLE ONLY public.committee_members ADD CONSTRAINT committee_members_role_check CHECK ((role = ANY (ARRAY['chair'::text, 'member'::text, 'observer'::text, 'secretary'::text])));

ALTER TABLE ONLY public.committee_members ADD CONSTRAINT committee_members_sample_unlinked CHECK ((NOT (is_sample AND (user_id IS NOT NULL))));

ALTER TABLE ONLY public.committee_minutes ADD CONSTRAINT committee_minutes_body_ar_check CHECK ((length(body_ar) <= 20000));

ALTER TABLE ONLY public.committee_minutes ADD CONSTRAINT committee_minutes_body_en_check CHECK ((length(body_en) <= 20000));

ALTER TABLE ONLY public.committee_recusals ADD CONSTRAINT committee_recusals_check CHECK (((length(reason) <= 500) AND ((kind = 'requester'::text) OR (length(btrim(reason)) >= 3))));

ALTER TABLE ONLY public.committee_recusals ADD CONSTRAINT committee_recusals_kind_check CHECK ((kind = ANY (ARRAY['declared'::text, 'requester'::text])));

ALTER TABLE ONLY public.committee_settings ADD CONSTRAINT committee_settings_cadence_check CHECK ((cadence = ANY (ARRAY['quarterly'::text, 'semiannual'::text])));

ALTER TABLE ONLY public.committee_settings ADD CONSTRAINT committee_settings_id_check CHECK ((id = 1));

ALTER TABLE ONLY public.committee_settings ADD CONSTRAINT committee_settings_majority_rule_check CHECK ((majority_rule = ANY (ARRAY['simple'::text, 'two_thirds'::text, 'unanimous'::text])));

ALTER TABLE ONLY public.committee_settings ADD CONSTRAINT committee_settings_minutes_per_item_check CHECK (((minutes_per_item >= 1) AND (minutes_per_item <= 120)));

ALTER TABLE ONLY public.committee_settings ADD CONSTRAINT committee_settings_pack_days_check CHECK (((pack_days >= 0) AND (pack_days <= 30)));

ALTER TABLE ONLY public.committee_settings ADD CONSTRAINT committee_settings_quorum_check CHECK (((quorum >= 0) AND (quorum <= 50)));

ALTER TABLE ONLY public.committee_settings ADD CONSTRAINT committee_settings_quorum_mode_check CHECK ((quorum_mode = ANY (ARRAY['auto'::text, 'fixed'::text])));

ALTER TABLE ONLY public.committee_votes ADD CONSTRAINT committee_votes_cast_by_check CHECK ((cast_by = ANY (ARRAY['proxy'::text, 'self'::text])));

ALTER TABLE ONLY public.committee_votes ADD CONSTRAINT committee_votes_vote_check CHECK ((vote = ANY (ARRAY['for'::text, 'against'::text, 'abstain'::text])));

ALTER TABLE ONLY public.dependency_advisories ADD CONSTRAINT dependency_advisories_advisory_id_check CHECK ((advisory_id ~ '^(GHSA(-[23456789cfghjmpqrvwx]{4}){3}|CVE-[0-9]{4}-[0-9]{4,7}|NPM-[0-9]{1,10})$'::text));

ALTER TABLE ONLY public.dependency_advisories ADD CONSTRAINT dependency_advisories_exposure_check CHECK ((exposure = ANY (ARRAY['production'::text, 'development'::text, 'unknown'::text])));

ALTER TABLE ONLY public.dependency_advisories ADD CONSTRAINT dependency_advisories_fingerprint_check CHECK ((fingerprint ~ '^[0-9a-f]{64}$'::text));

ALTER TABLE ONLY public.dependency_advisories ADD CONSTRAINT dependency_advisories_package_check CHECK (((length(package) >= 1) AND (length(package) <= 214)));

ALTER TABLE ONLY public.dependency_advisories ADD CONSTRAINT dependency_advisories_patched_version_check CHECK (((patched_version IS NULL) OR (length(patched_version) <= 100)));

ALTER TABLE ONLY public.dependency_advisories ADD CONSTRAINT dependency_advisories_severity_check CHECK ((severity = ANY (ARRAY['low'::text, 'moderate'::text, 'high'::text, 'critical'::text, 'unknown'::text])));

ALTER TABLE ONLY public.dependency_advisories ADD CONSTRAINT dependency_advisories_version_check CHECK (((length(version) >= 1) AND (length(version) <= 100)));

ALTER TABLE ONLY public.dependency_ingest_nonces ADD CONSTRAINT dependency_ingest_nonces_nonce_check CHECK ((nonce ~ '^[A-Za-z0-9_-]{22,64}$'::text));

ALTER TABLE ONLY public.dependency_monitor_settings ADD CONSTRAINT dependency_monitor_settings_id_check CHECK (id);

ALTER TABLE ONLY public.dependency_scan_reports ADD CONSTRAINT dependency_scan_reports_counts_check CHECK ((pg_column_size(counts) <= 2048));

ALTER TABLE ONLY public.dependency_scan_reports ADD CONSTRAINT dependency_scan_reports_event_check CHECK ((event = ANY (ARRAY['schedule'::text, 'push'::text, 'workflow_dispatch'::text, 'release'::text])));

ALTER TABLE ONLY public.dependency_scan_reports ADD CONSTRAINT dependency_scan_reports_head_sha_check CHECK ((head_sha ~ '^[0-9a-f]{40}$'::text));

ALTER TABLE ONLY public.dependency_scan_reports ADD CONSTRAINT dependency_scan_reports_incomplete_reasons_check CHECK ((cardinality(incomplete_reasons) <= 20));

ALTER TABLE ONLY public.dependency_scan_reports ADD CONSTRAINT dependency_scan_reports_repository_check CHECK ((repository ~ '^[A-Za-z0-9_.-]{1,100}/[A-Za-z0-9_.-]{1,100}$'::text));

ALTER TABLE ONLY public.dependency_scan_reports ADD CONSTRAINT dependency_scan_reports_run_attempt_check CHECK (((run_attempt >= 1) AND (run_attempt <= 100)));

ALTER TABLE ONLY public.dependency_scan_reports ADD CONSTRAINT dependency_scan_reports_run_id_check CHECK ((run_id > 0));

ALTER TABLE ONLY public.dependency_scan_reports ADD CONSTRAINT dependency_scan_reports_scan_status_check CHECK ((scan_status = ANY (ARRAY['complete'::text, 'incomplete'::text])));

ALTER TABLE ONLY public.dependency_scan_reports ADD CONSTRAINT dependency_scan_reports_workflow_check CHECK (((length(workflow) >= 1) AND (length(workflow) <= 100)));

ALTER TABLE ONLY public.digest_email_sends ADD CONSTRAINT digest_email_sends_code_check CHECK ((code ~ '^[a-z0-9_]{1,40}$'::text));

ALTER TABLE ONLY public.email_server_settings ADD CONSTRAINT email_server_settings_encryption_check CHECK ((encryption = ANY (ARRAY['starttls'::text, 'ssl'::text, 'none'::text])));

ALTER TABLE ONLY public.email_server_settings ADD CONSTRAINT email_server_settings_id_check CHECK (id);

ALTER TABLE ONLY public.email_server_settings ADD CONSTRAINT email_server_settings_no_password CHECK (((password IS NULL) OR (password = ''::text)));

ALTER TABLE ONLY public.email_server_settings ADD CONSTRAINT email_server_settings_smtp_port_check CHECK (((smtp_port >= 1) AND (smtp_port <= 65535)));

ALTER TABLE ONLY public.evaluation_reminder_settings ADD CONSTRAINT evaluation_reminder_settings_stale_days_check CHECK (((stale_days >= 30) AND (stale_days <= 730)));

ALTER TABLE ONLY public.external_references ADD CONSTRAINT external_references_external_id_check CHECK ((char_length(external_id) <= 200));

ALTER TABLE ONLY public.external_references ADD CONSTRAINT external_references_kind_check CHECK ((kind = ANY (ARRAY['repository'::text, 'ticket'::text, 'catalog'::text, 'group'::text, 'link'::text])));

ALTER TABLE ONLY public.external_references ADD CONSTRAINT external_references_provider_check CHECK ((provider = ANY (ARRAY['github'::text, 'gitlab'::text, 'jira'::text, 'azure_devops'::text, 'backstage'::text, 'entra'::text, 'other'::text])));

ALTER TABLE ONLY public.external_references ADD CONSTRAINT external_references_source_check CHECK ((source = ANY (ARRAY['manual'::text, 'sync'::text])));

ALTER TABLE ONLY public.external_references ADD CONSTRAINT external_references_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text])));

ALTER TABLE ONLY public.external_references ADD CONSTRAINT external_references_title_check CHECK ((char_length(title) <= 200));

ALTER TABLE ONLY public.external_references ADD CONSTRAINT external_references_url_check CHECK (((url ~ '^https://'::text) AND (char_length(url) <= 500)));

ALTER TABLE ONLY public.feature_flags ADD CONSTRAINT feature_flags_audience_check CHECK ((audience = ANY (ARRAY['everyone'::text, 'signed_in'::text, 'staff'::text, 'admins'::text])));

ALTER TABLE ONLY public.governance_policy ADD CONSTRAINT governance_policy_git_sync_mode_check CHECK ((git_sync_mode = ANY (ARRAY['direct'::text, 'proposal'::text])));

ALTER TABLE ONLY public.governance_policy ADD CONSTRAINT governance_policy_id_check CHECK (id);

ALTER TABLE ONLY public.governance_policy ADD CONSTRAINT governance_policy_quorum_check CHECK (((quorum >= 1) AND (quorum <= 9)));

ALTER TABLE ONLY public.integration_connectors ADD CONSTRAINT integration_connectors_config_check CHECK (((jsonb_typeof(config) = 'object'::text) AND (pg_column_size(config) < 4000)));

ALTER TABLE ONLY public.integration_connectors ADD CONSTRAINT integration_connectors_key_check CHECK ((key = ANY (ARRAY['entra'::text, 'github'::text, 'gitlab'::text, 'jira'::text, 'azure_devops'::text, 'teams'::text, 'slack'::text, 'backstage'::text])));

ALTER TABLE ONLY public.integration_connectors ADD CONSTRAINT integration_connectors_status_check CHECK ((status = ANY (ARRAY['not_configured'::text, 'configured'::text, 'ok'::text, 'error'::text])));

ALTER TABLE ONLY public.item_comments ADD CONSTRAINT item_comments_body_len CHECK (((char_length(body) >= 1) AND (char_length(body) <= 2000)));

ALTER TABLE ONLY public.notification_preferences ADD CONSTRAINT notification_preferences_digest_check CHECK ((digest = ANY (ARRAY['off'::text, 'daily'::text, 'weekly'::text])));

ALTER TABLE ONLY public.notification_preferences ADD CONSTRAINT notification_preferences_kinds_check CHECK ((kinds <@ ARRAY['ring'::text, 'section'::text, 'security'::text, 'status'::text, 'removed'::text, 'updated'::text, 'edition'::text]));

ALTER TABLE ONLY public.notification_preferences ADD CONSTRAINT notification_preferences_muted_item_ids_check CHECK ((cardinality(muted_item_ids) <= 500));

ALTER TABLE ONLY public.notifications ADD CONSTRAINT notifications_delivery_check CHECK ((delivery = ANY (ARRAY['instant'::text, 'digest'::text])));

ALTER TABLE ONLY public.notifications ADD CONSTRAINT notifications_email_status_check CHECK ((email_status = ANY (ARRAY['not_requested'::text, 'unavailable'::text])));

ALTER TABLE ONLY public.ops_error_groups ADD CONSTRAINT ops_error_groups_app_version_check CHECK ((length(app_version) <= 40));

ALTER TABLE ONLY public.ops_error_groups ADD CONSTRAINT ops_error_groups_category_check CHECK ((category = ANY (ARRAY['frontend'::text, 'unhandled_rejection'::text, 'server'::text, 'api'::text, 'database'::text, 'ai_provider'::text, 'email'::text, 'webhook'::text, 'job'::text])));

ALTER TABLE ONLY public.ops_error_groups ADD CONSTRAINT ops_error_groups_environment_check CHECK ((environment ~ '^[a-z0-9_-]{1,20}$'::text));

ALTER TABLE ONLY public.ops_error_groups ADD CONSTRAINT ops_error_groups_fingerprint_check CHECK ((fingerprint ~ '^[0-9a-f]{32}$'::text));

ALTER TABLE ONLY public.ops_error_groups ADD CONSTRAINT ops_error_groups_last_request_id_check CHECK (((last_request_id IS NULL) OR (last_request_id ~ '^[A-Za-z0-9._:-]{1,100}$'::text)));

ALTER TABLE ONLY public.ops_error_groups ADD CONSTRAINT ops_error_groups_message_check CHECK (((length(message) >= 1) AND (length(message) <= 500)));

ALTER TABLE ONLY public.ops_error_groups ADD CONSTRAINT ops_error_groups_module_check CHECK (((length(module) >= 1) AND (length(module) <= 120)));

ALTER TABLE ONLY public.ops_error_groups ADD CONSTRAINT ops_error_groups_occurrences_check CHECK ((occurrences >= 1));

ALTER TABLE ONLY public.ops_error_groups ADD CONSTRAINT ops_error_groups_severity_check CHECK ((severity = ANY (ARRAY['low'::text, 'medium'::text, 'high'::text, 'critical'::text])));

ALTER TABLE ONLY public.ops_error_groups ADD CONSTRAINT ops_error_groups_stack_check CHECK ((length(stack) <= 4000));

ALTER TABLE ONLY public.ops_error_groups ADD CONSTRAINT ops_error_groups_status_check CHECK ((status = ANY (ARRAY['new'::text, 'acknowledged'::text, 'resolved'::text, 'ignored'::text])));

ALTER TABLE ONLY public.ops_error_groups ADD CONSTRAINT ops_error_groups_trust_check CHECK ((trust = ANY (ARRAY['server'::text, 'client_reported'::text])));

ALTER TABLE ONLY public.ops_health_checks ADD CONSTRAINT ops_health_checks_error_code_check CHECK (((error_code IS NULL) OR (error_code ~ '^[a-z0-9_]{1,40}$'::text)));

ALTER TABLE ONLY public.ops_health_checks ADD CONSTRAINT ops_health_checks_latency_ms_check CHECK (((latency_ms IS NULL) OR ((latency_ms >= 0) AND (latency_ms <= 600000))));

ALTER TABLE ONLY public.ops_health_checks ADD CONSTRAINT ops_health_checks_source_check CHECK ((source = ANY (ARRAY['scheduled'::text, 'manual'::text, 'passive'::text])));

ALTER TABLE ONLY public.ops_health_checks ADD CONSTRAINT ops_health_checks_status_check CHECK ((status = ANY (ARRAY['operational'::text, 'degraded'::text, 'down'::text, 'unknown'::text])));

ALTER TABLE ONLY public.ops_incidents ADD CONSTRAINT ops_incidents_worst_status_check CHECK ((worst_status = ANY (ARRAY['degraded'::text, 'down'::text])));

ALTER TABLE ONLY public.ops_service_state ADD CONSTRAINT ops_service_state_status_check CHECK ((status = ANY (ARRAY['operational'::text, 'degraded'::text, 'down'::text, 'unknown'::text])));

ALTER TABLE ONLY public.ops_services ADD CONSTRAINT ops_services_degraded_ms_check CHECK (((degraded_ms >= 100) AND (degraded_ms <= 15000)));

ALTER TABLE ONLY public.ops_services ADD CONSTRAINT ops_services_fail_threshold_check CHECK (((fail_threshold >= 1) AND (fail_threshold <= 20)));

ALTER TABLE ONLY public.ops_services ADD CONSTRAINT ops_services_interval_seconds_check CHECK (((interval_seconds >= 60) AND (interval_seconds <= 86400)));

ALTER TABLE ONLY public.ops_services ADD CONSTRAINT ops_services_key_check CHECK ((key ~ '^[a-z_]{2,30}$'::text));

ALTER TABLE ONLY public.ops_services ADD CONSTRAINT ops_services_mode_check CHECK ((mode = ANY (ARRAY['active'::text, 'passive'::text])));

ALTER TABLE ONLY public.ops_services ADD CONSTRAINT ops_services_recover_threshold_check CHECK (((recover_threshold >= 1) AND (recover_threshold <= 20)));

ALTER TABLE ONLY public.ops_services ADD CONSTRAINT ops_services_timeout_ms_check CHECK (((timeout_ms >= 500) AND (timeout_ms <= 15000)));

ALTER TABLE ONLY public.perm_groups ADD CONSTRAINT perm_groups_name_check CHECK (((length(btrim(name)) >= 1) AND (length(btrim(name)) <= 80)));

ALTER TABLE ONLY public.perm_service_grants ADD CONSTRAINT perm_service_grants_level_check CHECK ((level = ANY (ARRAY['none'::text, 'read'::text, 'write'::text, 'admin'::text])));

ALTER TABLE ONLY public.perm_service_grants ADD CONSTRAINT perm_service_grants_subject_type_check CHECK ((subject_type = ANY (ARRAY['user'::text, 'group'::text])));

ALTER TABLE ONLY public.perm_services ADD CONSTRAINT perm_services_section_check CHECK ((section = ANY (ARRAY['content'::text, 'manage'::text, 'api'::text])));

ALTER TABLE ONLY public.radar_change_events ADD CONSTRAINT radar_change_events_operation_check CHECK ((operation = ANY (ARRAY['create'::text, 'update'::text, 'move'::text, 'delete'::text, 'restore'::text])));

ALTER TABLE ONLY public.radar_current_publication ADD CONSTRAINT radar_current_publication_id_check CHECK ((id = 1));

ALTER TABLE ONLY public.radar_events ADD CONSTRAINT radar_events_kind_check CHECK ((kind = ANY (ARRAY['view'::text, 'search'::text, 'tech'::text])));

ALTER TABLE ONLY public.radar_events ADD CONSTRAINT radar_events_query_check CHECK (((query IS NULL) OR (char_length(query) <= 200)));

ALTER TABLE ONLY public.radar_events ADD CONSTRAINT radar_events_visitor_id_check CHECK ((char_length(visitor_id) <= 64));

ALTER TABLE ONLY public.radar_publications ADD CONSTRAINT radar_publications_changelog_check CHECK ((char_length(changelog) <= 5000));

ALTER TABLE ONLY public.radar_publications ADD CONSTRAINT radar_publications_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'published'::text])));

ALTER TABLE ONLY public.radar_publications ADD CONSTRAINT radar_publications_title_check CHECK (((char_length(title) >= 3) AND (char_length(title) <= 120)));

ALTER TABLE ONLY public.radar_publish_policy ADD CONSTRAINT radar_publish_policy_id_check CHECK ((id = 1));

ALTER TABLE ONLY public.radar_search_miss_dismissals ADD CONSTRAINT radar_search_miss_dismissals_query_norm_check CHECK (((length(query_norm) >= 1) AND (length(query_norm) <= 120)));

ALTER TABLE ONLY public.radar_search_miss_dismissals ADD CONSTRAINT radar_search_miss_dismissals_reason_check CHECK (((reason IS NULL) OR (length(reason) <= 300)));

ALTER TABLE ONLY public.radar_search_misses ADD CONSTRAINT radar_search_misses_hits_check CHECK ((hits > 0));

ALTER TABLE ONLY public.radar_search_misses ADD CONSTRAINT radar_search_misses_query_norm_check CHECK (((length(query_norm) >= 2) AND (length(query_norm) <= 120)));

ALTER TABLE ONLY public.radar_search_misses ADD CONSTRAINT radar_search_misses_visitor_check CHECK ((visitor ~ '^[0-9a-f]{16}$'::text));

ALTER TABLE ONLY public.request_assignments ADD CONSTRAINT request_assignments_stage_check CHECK ((stage = ANY (ARRAY['triage'::text, 'architecture'::text, 'security'::text, 'financial'::text, 'committee'::text])));

ALTER TABLE ONLY public.request_decisions ADD CONSTRAINT request_decisions_action_check CHECK ((action = ANY (ARRAY['comment'::text, 'assign'::text, 'set_financial'::text, 'advance'::text, 'approve'::text, 'needs_info'::text, 'reject'::text, 'publish'::text, 'reopen'::text, 'attach'::text, 'reply'::text, 'withdraw'::text, 'edit'::text, 'committee_outcome'::text])));

ALTER TABLE ONLY public.request_decisions ADD CONSTRAINT request_decisions_reason_check CHECK ((length(reason) <= 5000));

ALTER TABLE ONLY public.request_tracking_settings ADD CONSTRAINT request_tracking_settings_due_soon_days_check CHECK (((due_soon_days >= 0) AND (due_soon_days <= 10)));

ALTER TABLE ONLY public.request_tracking_settings ADD CONSTRAINT request_tracking_settings_id_check CHECK (id);

ALTER TABLE ONLY public.request_tracking_settings ADD CONSTRAINT request_tracking_settings_sla_committee_check CHECK (((sla_committee >= 1) AND (sla_committee <= 90)));

ALTER TABLE ONLY public.request_tracking_settings ADD CONSTRAINT request_tracking_settings_sla_in_review_check CHECK (((sla_in_review >= 1) AND (sla_in_review <= 60)));

ALTER TABLE ONLY public.request_tracking_settings ADD CONSTRAINT request_tracking_settings_sla_submitted_check CHECK (((sla_submitted >= 1) AND (sla_submitted <= 60)));

ALTER TABLE ONLY public.request_update_email_sends ADD CONSTRAINT request_update_email_sends_code_check CHECK (((code IS NULL) OR (length(code) <= 40)));

ALTER TABLE ONLY public.request_update_email_sends ADD CONSTRAINT request_update_email_sends_stage_key_check CHECK (((length(stage_key) >= 1) AND (length(stage_key) <= 80)));

ALTER TABLE ONLY public.request_update_email_sends ADD CONSTRAINT request_update_email_sends_title_check CHECK ((length(title) <= 300));

ALTER TABLE ONLY public.review_cycle_policy ADD CONSTRAINT review_cycle_policy_criticality_check CHECK ((criticality = ANY (ARRAY['low'::text, 'normal'::text, 'high'::text, 'critical'::text])));

ALTER TABLE ONLY public.review_cycle_policy ADD CONSTRAINT review_cycle_policy_cycle_days_check CHECK (((cycle_days >= 7) AND (cycle_days <= 1095)));

ALTER TABLE ONLY public.review_cycle_policy ADD CONSTRAINT review_cycle_policy_ring_check CHECK ((ring = ANY (ARRAY['adopt'::text, 'trial'::text, 'assess'::text, 'hold'::text])));

ALTER TABLE ONLY public.review_events ADD CONSTRAINT review_events_kind_check CHECK ((kind = ANY (ARRAY['set'::text, 'extend'::text, 'reviewed'::text, 'plan'::text, 'owner'::text, 'notified'::text])));

ALTER TABLE ONLY public.saved_views ADD CONSTRAINT saved_views_filters_check CHECK (((jsonb_typeof(filters) = 'object'::text) AND (pg_column_size(filters) < 4000)));

ALTER TABLE ONLY public.saved_views ADD CONSTRAINT saved_views_name_check CHECK (((char_length(name) >= 1) AND (char_length(name) <= 80)));

ALTER TABLE ONLY public.saved_views ADD CONSTRAINT saved_views_team_check CHECK ((char_length(team) <= 80));

ALTER TABLE ONLY public.security_events ADD CONSTRAINT security_events_action_check CHECK (((length(action) >= 1) AND (length(action) <= 80)));

ALTER TABLE ONLY public.security_events ADD CONSTRAINT security_events_category_check CHECK ((category = ANY (ARRAY['unauthorized'::text, 'permission_denied'::text, 'rate_limit'::text, 'ai_security'::text, 'admin_change'::text, 'auth'::text, 'origin_rejected'::text, 'csp_violation'::text, 'suspicious'::text])));

ALTER TABLE ONLY public.security_events ADD CONSTRAINT security_events_details_check CHECK ((length(details) <= 500));

ALTER TABLE ONLY public.security_events ADD CONSTRAINT security_events_ip_hash_check CHECK (((ip_hash IS NULL) OR (ip_hash ~ '^[0-9a-f]{16}$'::text)));

ALTER TABLE ONLY public.security_events ADD CONSTRAINT security_events_request_id_check CHECK (((request_id IS NULL) OR (request_id ~ '^[A-Za-z0-9._:-]{1,100}$'::text)));

ALTER TABLE ONLY public.security_events ADD CONSTRAINT security_events_resource_check CHECK ((length(resource) <= 200));

ALTER TABLE ONLY public.security_events ADD CONSTRAINT security_events_severity_check CHECK ((severity = ANY (ARRAY['info'::text, 'low'::text, 'medium'::text, 'high'::text, 'critical'::text])));

ALTER TABLE ONLY public.security_events ADD CONSTRAINT security_events_source_check CHECK (((length(source) >= 1) AND (length(source) <= 40)));

ALTER TABLE ONLY public.security_events ADD CONSTRAINT security_events_trust_check CHECK ((trust = ANY (ARRAY['server'::text, 'client_reported'::text])));

ALTER TABLE ONLY public.security_setting_reviews ADD CONSTRAINT security_setting_reviews_check CHECK (((decided_by IS NULL) OR (decided_by <> requested_by)));

ALTER TABLE ONLY public.security_setting_reviews ADD CONSTRAINT security_setting_reviews_reason_check CHECK ((length(btrim(reason)) >= 5));

ALTER TABLE ONLY public.security_setting_reviews ADD CONSTRAINT security_setting_reviews_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text, 'applied'::text])));

ALTER TABLE ONLY public.team_usage ADD CONSTRAINT team_usage_note_check CHECK (((note IS NULL) OR (char_length(note) <= 500)));

ALTER TABLE ONLY public.team_usage ADD CONSTRAINT team_usage_status_check CHECK ((status = ANY (ARRAY['evaluating'::text, 'using'::text, 'retiring'::text])));

ALTER TABLE ONLY public.team_webhook_queue ADD CONSTRAINT team_webhook_queue_event_check CHECK ((event = ANY (ARRAY['ring_move'::text, 'added'::text, 'removed'::text, 'assessment_approved'::text, 'committee_decision'::text, 'request_submitted'::text, 'request_decided'::text, 'evaluation_summary'::text])));

ALTER TABLE ONLY public.team_webhooks ADD CONSTRAINT team_webhooks_id_check CHECK ((id = 1));

ALTER TABLE ONLY public.teams ADD CONSTRAINT teams_name_len CHECK (((char_length(btrim(name)) >= 2) AND (char_length(btrim(name)) <= 80)));

ALTER TABLE ONLY public.tech_assessment_events ADD CONSTRAINT tech_assessment_events_action_check CHECK ((action = ANY (ARRAY['create'::text, 'update'::text, 'submit'::text, 'approve'::text, 'return_draft'::text])));

ALTER TABLE ONLY public.tech_assessment_scores ADD CONSTRAINT tech_assessment_scores_note_check CHECK ((length(note) <= 1000));

ALTER TABLE ONLY public.tech_assessment_scores ADD CONSTRAINT tech_assessment_scores_score_check CHECK (((score >= 1) AND (score <= 5)));

ALTER TABLE ONLY public.tech_assessments ADD CONSTRAINT tech_assessments_rationale_check CHECK ((length(rationale) <= 4000));

ALTER TABLE ONLY public.tech_assessments ADD CONSTRAINT tech_assessments_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'in_review'::text, 'approved'::text])));

ALTER TABLE ONLY public.tech_feedback ADD CONSTRAINT tech_feedback_check CHECK (((NOT helpful) OR ((cardinality(reasons) = 0) AND (comment IS NULL))));

ALTER TABLE ONLY public.tech_feedback ADD CONSTRAINT tech_feedback_comment_check CHECK (((comment IS NULL) OR (((length(comment) >= 1) AND (length(comment) <= 500)) AND (comment !~ '[<>]'::text))));

ALTER TABLE ONLY public.tech_feedback ADD CONSTRAINT tech_feedback_item_id_check CHECK (((length(item_id) >= 1) AND (length(item_id) <= 120)));

ALTER TABLE ONLY public.tech_feedback ADD CONSTRAINT tech_feedback_reasons_check CHECK (((reasons <@ ARRAY['outdated'::text, 'missing_info'::text, 'unclear'::text, 'wrong_ring'::text]) AND (cardinality(reasons) <= 4)));

ALTER TABLE ONLY public.tech_feedback ADD CONSTRAINT tech_feedback_voter_check CHECK ((voter ~ '^[0-9a-f]{64}$'::text));

ALTER TABLE ONLY public.tech_feedback ADD CONSTRAINT tech_feedback_voter_kind_check CHECK ((voter_kind = ANY (ARRAY['browser'::text, 'account'::text])));

ALTER TABLE ONLY public.tech_feedback_salt ADD CONSTRAINT tech_feedback_salt_id_check CHECK (id);

ALTER TABLE ONLY public.tech_feedback_settings ADD CONSTRAINT tech_feedback_settings_id_check CHECK (id);

ALTER TABLE ONLY public.technology_requests ADD CONSTRAINT technology_requests_committee_outcome_check CHECK (((committee_outcome IS NULL) OR (committee_outcome = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text, 'deferred'::text, 'changes_requested'::text]))));

ALTER TABLE ONLY public.technology_requests ADD CONSTRAINT technology_requests_kind_check CHECK ((kind = ANY (ARRAY['add'::text, 'move'::text, 'edit'::text, 'remove'::text])));

ALTER TABLE ONLY public.technology_requests ADD CONSTRAINT technology_requests_stage_check CHECK ((stage = ANY (ARRAY['triage'::text, 'architecture'::text, 'security'::text, 'financial'::text, 'committee'::text, 'decided'::text])));

ALTER TABLE ONLY public.technology_requests ADD CONSTRAINT technology_requests_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'needs_info'::text, 'approved'::text, 'rejected'::text, 'withdrawn'::text])));

ALTER TABLE ONLY public.technology_stewardship ADD CONSTRAINT technology_stewardship_adr_links_check CHECK ((cardinality(adr_links) <= 20));

ALTER TABLE ONLY public.technology_stewardship ADD CONSTRAINT technology_stewardship_criticality_check CHECK ((criticality = ANY (ARRAY['low'::text, 'normal'::text, 'high'::text, 'critical'::text])));

ALTER TABLE ONLY public.technology_stewardship ADD CONSTRAINT technology_stewardship_dependencies_check CHECK ((cardinality(dependencies) <= 50));

ALTER TABLE ONLY public.technology_stewardship ADD CONSTRAINT technology_stewardship_migration_milestone_check CHECK ((length(migration_milestone) <= 500));

ALTER TABLE ONLY public.technology_stewardship ADD CONSTRAINT technology_stewardship_owner_team_check CHECK ((length(owner_team) <= 120));

ALTER TABLE ONLY public.technology_stewardship ADD CONSTRAINT technology_stewardship_plan_kind_check CHECK ((plan_kind = ANY (ARRAY['none'::text, 'adoption'::text, 'deprecation'::text])));

ALTER TABLE ONLY public.webhook_channels ADD CONSTRAINT webhook_channels_events_check CHECK ((events <@ ARRAY['ring_move'::text, 'added'::text, 'removed'::text, 'assessment_approved'::text, 'committee_decision'::text, 'request_submitted'::text, 'request_decided'::text, 'evaluation_summary'::text]));

ALTER TABLE ONLY public.webhook_channels ADD CONSTRAINT webhook_channels_kind_check CHECK ((kind = ANY (ARRAY['slack'::text, 'teams'::text])));

ALTER TABLE ONLY public.webhook_channels ADD CONSTRAINT webhook_channels_name_check CHECK (((length(TRIM(BOTH FROM name)) >= 1) AND (length(TRIM(BOTH FROM name)) <= 100)));

ALTER TABLE ONLY public.webhook_channels ADD CONSTRAINT webhook_channels_teams_secret_check CHECK (((kind <> 'teams'::text) OR ((url_secret IS NOT NULL) AND (url = ''::text)))) NOT VALID;

ALTER TABLE ONLY public.webhook_channels ADD CONSTRAINT webhook_channels_test_status_check CHECK ((test_status = ANY (ARRAY['untested'::text, 'ok'::text, 'failed'::text])));

ALTER TABLE ONLY public.webhook_channels ADD CONSTRAINT webhook_channels_url_secret_check CHECK (((url_secret IS NULL) OR (url_secret ~ '^TEAMS_WEBHOOK_URL(_[A-Z0-9]{1,20})?$'::text)));

ALTER TABLE ONLY public.webhook_deliveries ADD CONSTRAINT webhook_deliveries_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'sent'::text, 'failed'::text, 'dead'::text])));

ALTER TABLE ONLY public.ai_suggestion_requests ADD CONSTRAINT ai_suggestion_requests_suggestion_id_fkey FOREIGN KEY (suggestion_id) REFERENCES ai_suggestions(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.ai_usage ADD CONSTRAINT ai_usage_price_version_fk FOREIGN KEY (price_version_id) REFERENCES ai_price_versions(id);

ALTER TABLE ONLY public.committee_actions ADD CONSTRAINT committee_actions_agenda_item_id_fkey FOREIGN KEY (agenda_item_id) REFERENCES committee_agenda_items(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.committee_actions ADD CONSTRAINT committee_actions_meeting_id_fkey FOREIGN KEY (meeting_id) REFERENCES committee_meetings(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.committee_actions ADD CONSTRAINT committee_actions_owner_member_id_fkey FOREIGN KEY (owner_member_id) REFERENCES committee_members(id);

ALTER TABLE ONLY public.committee_agenda_items ADD CONSTRAINT committee_agenda_items_meeting_id_fkey FOREIGN KEY (meeting_id) REFERENCES committee_meetings(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.committee_attendance ADD CONSTRAINT committee_attendance_meeting_id_fkey FOREIGN KEY (meeting_id) REFERENCES committee_meetings(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.committee_attendance ADD CONSTRAINT committee_attendance_member_id_fkey FOREIGN KEY (member_id) REFERENCES committee_members(id);

ALTER TABLE ONLY public.committee_circulations ADD CONSTRAINT committee_circulations_agenda_item_id_fkey FOREIGN KEY (agenda_item_id) REFERENCES committee_agenda_items(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.committee_comments ADD CONSTRAINT committee_comments_agenda_item_id_fkey FOREIGN KEY (agenda_item_id) REFERENCES committee_agenda_items(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.committee_minutes ADD CONSTRAINT committee_minutes_meeting_id_fkey FOREIGN KEY (meeting_id) REFERENCES committee_meetings(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.committee_pack_emails ADD CONSTRAINT committee_pack_emails_meeting_id_fkey FOREIGN KEY (meeting_id) REFERENCES committee_meetings(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.committee_recusals ADD CONSTRAINT committee_recusals_agenda_item_id_fkey FOREIGN KEY (agenda_item_id) REFERENCES committee_agenda_items(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.committee_recusals ADD CONSTRAINT committee_recusals_member_id_fkey FOREIGN KEY (member_id) REFERENCES committee_members(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.committee_votes ADD CONSTRAINT committee_votes_agenda_item_id_fkey FOREIGN KEY (agenda_item_id) REFERENCES committee_agenda_items(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.committee_votes ADD CONSTRAINT committee_votes_member_id_fkey FOREIGN KEY (member_id) REFERENCES committee_members(id);

ALTER TABLE ONLY public.dependency_advisories ADD CONSTRAINT dependency_advisories_last_report_id_fkey FOREIGN KEY (last_report_id) REFERENCES dependency_scan_reports(id);

ALTER TABLE ONLY public.external_references ADD CONSTRAINT external_references_item_id_fkey FOREIGN KEY (item_id) REFERENCES radar_items(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.feature_flag_events ADD CONSTRAINT feature_flag_events_key_fkey FOREIGN KEY (key) REFERENCES feature_registry(key);

ALTER TABLE ONLY public.feature_flags ADD CONSTRAINT feature_flags_key_fkey FOREIGN KEY (key) REFERENCES feature_registry(key);

ALTER TABLE ONLY public.item_comments ADD CONSTRAINT item_comments_item_id_fkey FOREIGN KEY (item_id) REFERENCES radar_items(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.item_comments ADD CONSTRAINT item_comments_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES item_comments(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.notifications ADD CONSTRAINT notifications_outbox_id_fkey FOREIGN KEY (outbox_id) REFERENCES notification_outbox(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.ops_error_daily ADD CONSTRAINT ops_error_daily_group_id_fkey FOREIGN KEY (group_id) REFERENCES ops_error_groups(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.ops_health_checks ADD CONSTRAINT ops_health_checks_service_fkey FOREIGN KEY (service) REFERENCES ops_services(key);

ALTER TABLE ONLY public.ops_incidents ADD CONSTRAINT ops_incidents_service_fkey FOREIGN KEY (service) REFERENCES ops_services(key);

ALTER TABLE ONLY public.ops_service_state ADD CONSTRAINT ops_service_state_service_fkey FOREIGN KEY (service) REFERENCES ops_services(key);

ALTER TABLE ONLY public.perm_group_members ADD CONSTRAINT perm_group_members_group_id_fkey FOREIGN KEY (group_id) REFERENCES perm_groups(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.perm_group_quadrants ADD CONSTRAINT perm_group_quadrants_group_id_fkey FOREIGN KEY (group_id) REFERENCES perm_groups(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.perm_group_technologies ADD CONSTRAINT perm_group_technologies_group_id_fkey FOREIGN KEY (group_id) REFERENCES perm_groups(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.perm_group_technologies ADD CONSTRAINT perm_group_technologies_item_id_fkey FOREIGN KEY (item_id) REFERENCES radar_items(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.perm_service_grants ADD CONSTRAINT perm_service_grants_service_key_fkey FOREIGN KEY (service_key) REFERENCES perm_services(key) ON DELETE CASCADE;

ALTER TABLE ONLY public.perm_user_technologies ADD CONSTRAINT perm_user_technologies_item_id_fkey FOREIGN KEY (item_id) REFERENCES radar_items(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.radar_current_publication ADD CONSTRAINT radar_current_publication_publication_id_fkey FOREIGN KEY (publication_id) REFERENCES radar_publications(id);

ALTER TABLE ONLY public.radar_publication_items ADD CONSTRAINT radar_publication_items_publication_id_fkey FOREIGN KEY (publication_id) REFERENCES radar_publications(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.request_assignments ADD CONSTRAINT request_assignments_request_id_fkey FOREIGN KEY (request_id) REFERENCES technology_requests(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.request_decisions ADD CONSTRAINT request_decisions_request_id_fkey FOREIGN KEY (request_id) REFERENCES technology_requests(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.team_usage ADD CONSTRAINT team_usage_item_id_fkey FOREIGN KEY (item_id) REFERENCES radar_items(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.team_usage ADD CONSTRAINT team_usage_team_id_fkey FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.tech_assessment_events ADD CONSTRAINT tech_assessment_events_assessment_id_fkey FOREIGN KEY (assessment_id) REFERENCES tech_assessments(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.tech_assessment_scores ADD CONSTRAINT tech_assessment_scores_assessment_id_fkey FOREIGN KEY (assessment_id) REFERENCES tech_assessments(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.tech_assessment_scores ADD CONSTRAINT tech_assessment_scores_criterion_key_fkey FOREIGN KEY (criterion_key) REFERENCES assessment_criteria(key);

ALTER TABLE ONLY public.tech_assessments ADD CONSTRAINT tech_assessments_item_id_fkey FOREIGN KEY (item_id) REFERENCES radar_items(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.user_roles ADD CONSTRAINT user_roles_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.webhook_deliveries ADD CONSTRAINT webhook_deliveries_channel_id_fkey FOREIGN KEY (channel_id) REFERENCES webhook_channels(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.webhook_deliveries ADD CONSTRAINT webhook_deliveries_queue_id_fkey FOREIGN KEY (queue_id) REFERENCES team_webhook_queue(id);

CREATE INDEX admin_activity_created_idx ON public.admin_activity USING btree (created_at DESC);

CREATE INDEX admin_credential_requests_pending ON public.admin_credential_requests USING btree (status, created_at DESC);

CREATE INDEX ai_block_history_user_time ON public.ai_block_history USING btree (user_id, blocked_at DESC);

CREATE INDEX ai_price_effective_idx ON public.ai_price_versions USING btree (model, effective_at DESC);

CREATE INDEX ai_security_events_user_time ON public.ai_security_events USING btree (user_id, occurred_at DESC);

CREATE INDEX ai_suggestions_created_idx ON public.ai_suggestions USING btree (created_at DESC);

CREATE INDEX ai_suggestions_period_idx ON public.ai_suggestions USING btree (period, kind) WHERE (period IS NOT NULL);

CREATE UNIQUE INDEX ai_suggestions_scheduled_once ON public.ai_suggestions USING btree (kind, lang, period) WHERE scheduled;

CREATE INDEX ai_usage_analytics_idx ON public.ai_usage USING btree (started_at DESC, provider, model);

CREATE INDEX ai_usage_price_version_id_fk_idx ON public.ai_usage USING btree (price_version_id);

CREATE INDEX ai_usage_running_idx ON public.ai_usage USING btree (status) WHERE (status = 'running'::text);

CREATE INDEX ai_usage_started_idx ON public.ai_usage USING btree (started_at);

CREATE INDEX ai_usage_user_started_idx ON public.ai_usage USING btree (user_id, started_at);

CREATE INDEX api_rate_limits_window ON public.api_rate_limits USING btree (window_start);

CREATE INDEX assistant_logs_created_idx ON public.assistant_logs USING btree (created_at DESC);

CREATE INDEX committee_actions_item_idx ON public.committee_actions USING btree (agenda_item_id);

CREATE INDEX committee_actions_meeting_idx ON public.committee_actions USING btree (meeting_id);

CREATE INDEX committee_actions_owner_member_id_fk_idx ON public.committee_actions USING btree (owner_member_id);

CREATE INDEX committee_agenda_meeting_idx ON public.committee_agenda_items USING btree (meeting_id, sort);

CREATE INDEX committee_attendance_member_id_fk_idx ON public.committee_attendance USING btree (member_id);

CREATE UNIQUE INDEX committee_circulations_open_uq ON public.committee_circulations USING btree (agenda_item_id) WHERE (status = 'open'::text);

CREATE INDEX committee_comments_item_idx ON public.committee_comments USING btree (agenda_item_id, created_at);

CREATE UNIQUE INDEX committee_members_email_set_uq ON public.committee_members USING btree (lower(email)) WHERE (email <> ''::text);

CREATE UNIQUE INDEX committee_members_user_uq ON public.committee_members USING btree (user_id) WHERE (user_id IS NOT NULL);

CREATE INDEX committee_recusals_member_id_fk_idx ON public.committee_recusals USING btree (member_id);

CREATE INDEX committee_votes_member_id_fk_idx ON public.committee_votes USING btree (member_id);

CREATE INDEX dependency_advisories_last_report_id_fk_idx ON public.dependency_advisories USING btree (last_report_id);

CREATE INDEX feature_flag_events_key_fk_idx ON public.feature_flag_events USING btree (key);

CREATE INDEX item_comments_item_id_fk_idx ON public.item_comments USING btree (item_id);

CREATE INDEX item_comments_parent_id_fk_idx ON public.item_comments USING btree (parent_id);

CREATE INDEX notifications_outbox_id_fk_idx ON public.notifications USING btree (outbox_id);

CREATE INDEX notifications_user_idx ON public.notifications USING btree (user_id, created_at DESC);

CREATE INDEX ops_error_groups_last_seen_idx ON public.ops_error_groups USING btree (last_seen DESC);

CREATE INDEX ops_health_checks_service_time_idx ON public.ops_health_checks USING btree (service, checked_at DESC);

CREATE INDEX ops_incidents_service_fk_idx ON public.ops_incidents USING btree (service);

CREATE INDEX ops_incidents_started_idx ON public.ops_incidents USING btree (started_at DESC);

CREATE INDEX perm_group_technologies_item_id_fk_idx ON public.perm_group_technologies USING btree (item_id);

CREATE INDEX perm_service_grants_service_key_fk_idx ON public.perm_service_grants USING btree (service_key);

CREATE INDEX perm_user_technologies_item_id_fk_idx ON public.perm_user_technologies USING btree (item_id);

CREATE INDEX radar_change_events_item_idx ON public.radar_change_events USING btree (item_id, created_at DESC);

CREATE INDEX radar_current_publication_publication_id_fk_idx ON public.radar_current_publication USING btree (publication_id);

CREATE INDEX radar_events_created_idx ON public.radar_events USING btree (created_at DESC);

CREATE INDEX radar_events_fp_time ON public.radar_events USING btree (fingerprint, created_at DESC);

CREATE INDEX radar_events_time ON public.radar_events USING btree (created_at);

CREATE INDEX request_assignments_reviewer ON public.request_assignments USING btree (reviewer_id);

CREATE UNIQUE INDEX request_decisions_one_publish ON public.request_decisions USING btree (request_id) WHERE (action = 'publish'::text);

CREATE UNIQUE INDEX request_decisions_one_vote ON public.request_decisions USING btree (request_id, round, actor_id) WHERE ((action = 'approve'::text) AND (stage = 'committee'::text));

CREATE INDEX request_decisions_request ON public.request_decisions USING btree (request_id, id);

CREATE INDEX review_events_item_idx ON public.review_events USING btree (item_id, created_at DESC);

CREATE INDEX saved_views_owner_idx ON public.saved_views USING btree (owner_id);

CREATE INDEX security_events_time_idx ON public.security_events USING btree (occurred_at DESC);

CREATE INDEX team_usage_item_id_fk_idx ON public.team_usage USING btree (item_id);

CREATE UNIQUE INDEX teams_name_uq ON public.teams USING btree (lower(btrim(name)));

CREATE INDEX tech_assessment_events_assessment_id_fk_idx ON public.tech_assessment_events USING btree (assessment_id);

CREATE INDEX tech_assessment_scores_criterion_key_fk_idx ON public.tech_assessment_scores USING btree (criterion_key);

CREATE INDEX tech_assessments_item_idx ON public.tech_assessments USING btree (item_id, created_at DESC);

CREATE INDEX tech_feedback_created_idx ON public.tech_feedback USING btree (created_at);

CREATE INDEX tech_feedback_voter_idx ON public.tech_feedback USING btree (voter, item_id, created_at DESC);

CREATE INDEX technology_requests_owner ON public.technology_requests USING btree (user_id, created_at DESC);

CREATE INDEX technology_requests_stage ON public.technology_requests USING btree (stage, stage_due_at);

CREATE INDEX technology_requests_status ON public.technology_requests USING btree (status, created_at DESC);

CREATE UNIQUE INDEX user_roles_one_role_per_user ON public.user_roles USING btree (user_id);

CREATE INDEX webhook_deliveries_channel_id_fk_idx ON public.webhook_deliveries USING btree (channel_id);

CREATE VIEW public.feature_flags_public WITH (security_barrier=true) AS  SELECT key,
    enabled,
    audience
   FROM feature_flags;

CREATE VIEW public.feature_registry_defaults WITH (security_invoker=true) AS  SELECT key,
    core,
    default_on,
    depends_on,
    depends_on_any
   FROM feature_registry;

CREATE TRIGGER on_auth_user_created_role AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION handle_first_admin();

CREATE TRIGGER admin_activity_no_change BEFORE DELETE OR UPDATE ON public.admin_activity FOR EACH ROW EXECUTE FUNCTION admin_activity_immutable();

CREATE TRIGGER admin_activity_no_truncate BEFORE TRUNCATE ON public.admin_activity FOR EACH STATEMENT EXECUTE FUNCTION admin_activity_no_truncate();

CREATE TRIGGER ai_price_version_immutable BEFORE DELETE OR UPDATE ON public.ai_price_versions FOR EACH ROW EXECUTE FUNCTION ai_price_version_locked();

CREATE TRIGGER ai_price_version_no_truncate BEFORE TRUNCATE ON public.ai_price_versions FOR EACH STATEMENT EXECUTE FUNCTION ai_price_version_locked();

CREATE TRIGGER ops_capture_ai_failure AFTER UPDATE OF status ON public.ai_usage FOR EACH ROW EXECUTE FUNCTION ops_capture_integration_failure();

CREATE TRIGGER committee_actions_feature_write BEFORE INSERT OR DELETE OR UPDATE ON public.committee_actions FOR EACH ROW EXECUTE FUNCTION feature_table_write_gate('governance_committee');

CREATE TRIGGER committee_actions_lock BEFORE INSERT OR DELETE OR UPDATE ON public.committee_actions FOR EACH ROW EXECUTE FUNCTION committee_finalized_guard();

CREATE TRIGGER committee_agenda_feature_write BEFORE INSERT OR DELETE OR UPDATE ON public.committee_agenda_items FOR EACH ROW EXECUTE FUNCTION feature_table_write_gate('governance_committee');

CREATE TRIGGER committee_agenda_lock BEFORE INSERT OR DELETE OR UPDATE ON public.committee_agenda_items FOR EACH ROW EXECUTE FUNCTION committee_finalized_guard();

CREATE TRIGGER committee_agenda_request_sync AFTER INSERT OR DELETE ON public.committee_agenda_items FOR EACH ROW EXECUTE FUNCTION request_committee_agenda_sync();

CREATE TRIGGER committee_attendance_feature_write BEFORE INSERT OR DELETE OR UPDATE ON public.committee_attendance FOR EACH ROW EXECUTE FUNCTION feature_table_write_gate('governance_committee');

CREATE TRIGGER committee_attendance_lock BEFORE INSERT OR DELETE OR UPDATE ON public.committee_attendance FOR EACH ROW EXECUTE FUNCTION committee_finalized_guard();

CREATE TRIGGER committee_circulations_feature_write BEFORE INSERT OR DELETE OR UPDATE ON public.committee_circulations FOR EACH ROW EXECUTE FUNCTION feature_table_write_gate('governance_committee');

CREATE TRIGGER committee_circulations_lock BEFORE INSERT OR DELETE OR UPDATE ON public.committee_circulations FOR EACH ROW EXECUTE FUNCTION committee_item_child_guard();

CREATE TRIGGER committee_comments_feature_write BEFORE INSERT OR DELETE OR UPDATE ON public.committee_comments FOR EACH ROW EXECUTE FUNCTION feature_table_write_gate('governance_committee');

CREATE TRIGGER committee_comments_lock BEFORE INSERT OR DELETE OR UPDATE ON public.committee_comments FOR EACH ROW EXECUTE FUNCTION committee_item_child_guard();

CREATE TRIGGER committee_managers_feature_write BEFORE INSERT OR DELETE OR UPDATE ON public.committee_managers FOR EACH ROW EXECUTE FUNCTION feature_table_write_gate('governance_committee');

CREATE TRIGGER committee_meeting_request_outcome AFTER UPDATE OF status ON public.committee_meetings FOR EACH ROW EXECUTE FUNCTION request_committee_finalize();

CREATE TRIGGER committee_meetings_feature_write BEFORE INSERT OR DELETE OR UPDATE ON public.committee_meetings FOR EACH ROW EXECUTE FUNCTION feature_table_write_gate('governance_committee');

CREATE TRIGGER committee_meetings_lock BEFORE DELETE OR UPDATE ON public.committee_meetings FOR EACH ROW EXECUTE FUNCTION committee_finalized_guard();

CREATE TRIGGER committee_meetings_webhook AFTER UPDATE OF status ON public.committee_meetings FOR EACH ROW EXECUTE FUNCTION webhook_committee_enqueue();

CREATE TRIGGER committee_members_feature_write BEFORE INSERT OR DELETE OR UPDATE ON public.committee_members FOR EACH ROW EXECUTE FUNCTION feature_table_write_gate('governance_committee');

CREATE TRIGGER committee_minutes_feature_write BEFORE INSERT OR DELETE OR UPDATE ON public.committee_minutes FOR EACH ROW EXECUTE FUNCTION feature_table_write_gate('governance_committee');

CREATE TRIGGER committee_minutes_finalized BEFORE INSERT OR DELETE OR UPDATE ON public.committee_minutes FOR EACH ROW EXECUTE FUNCTION committee_finalized_guard();

CREATE TRIGGER committee_recusals_feature_write BEFORE INSERT OR DELETE OR UPDATE ON public.committee_recusals FOR EACH ROW EXECUTE FUNCTION feature_table_write_gate('governance_committee');

CREATE TRIGGER committee_recusals_lock BEFORE INSERT OR DELETE OR UPDATE ON public.committee_recusals FOR EACH ROW EXECUTE FUNCTION committee_item_child_guard();

CREATE TRIGGER committee_settings_feature_write BEFORE INSERT OR DELETE OR UPDATE ON public.committee_settings FOR EACH ROW EXECUTE FUNCTION feature_table_write_gate('governance_committee');

CREATE TRIGGER committee_votes_feature_write BEFORE INSERT OR DELETE OR UPDATE ON public.committee_votes FOR EACH ROW EXECUTE FUNCTION feature_table_write_gate('governance_committee');

CREATE TRIGGER committee_votes_lock BEFORE INSERT OR DELETE OR UPDATE ON public.committee_votes FOR EACH ROW EXECUTE FUNCTION committee_item_child_guard();

CREATE TRIGGER ops_capture_email_failure AFTER INSERT OR UPDATE OF code ON public.digest_email_sends FOR EACH ROW EXECUTE FUNCTION ops_capture_integration_failure();

CREATE TRIGGER evaluation_reminder_runs_webhook AFTER INSERT ON public.evaluation_reminder_runs FOR EACH ROW EXECUTE FUNCTION webhook_evaluation_enqueue();

CREATE TRIGGER external_reference_service_write BEFORE INSERT OR DELETE OR UPDATE ON public.external_references FOR EACH ROW EXECUTE FUNCTION feature_table_write_gate('integrations_center');

CREATE TRIGGER external_references_audit AFTER INSERT OR DELETE OR UPDATE ON public.external_references FOR EACH ROW EXECUTE FUNCTION integration_audit();

CREATE TRIGGER feature_event_no_truncate BEFORE TRUNCATE ON public.feature_flag_events FOR EACH STATEMENT EXECUTE FUNCTION feature_event_immutable();

CREATE TRIGGER feature_event_no_update BEFORE DELETE OR UPDATE ON public.feature_flag_events FOR EACH ROW EXECUTE FUNCTION feature_event_immutable();

CREATE TRIGGER integration_connectors_audit AFTER UPDATE ON public.integration_connectors FOR EACH ROW EXECUTE FUNCTION integration_audit();

CREATE TRIGGER integration_connectors_guard BEFORE UPDATE ON public.integration_connectors FOR EACH ROW EXECUTE FUNCTION integration_connectors_guard();

CREATE TRIGGER integration_service_write BEFORE INSERT OR DELETE OR UPDATE ON public.integration_connectors FOR EACH ROW EXECUTE FUNCTION feature_table_write_gate('integrations_center');

CREATE TRIGGER weekly_preference_service_write BEFORE INSERT OR UPDATE ON public.notification_preferences FOR EACH ROW EXECUTE FUNCTION weekly_preference_feature_gate();

CREATE TRIGGER ops_error_groups_no_truncate BEFORE TRUNCATE ON public.ops_error_groups FOR EACH STATEMENT EXECUTE FUNCTION ops_history_lock();

CREATE TRIGGER ops_health_checks_lock BEFORE DELETE OR UPDATE ON public.ops_health_checks FOR EACH ROW EXECUTE FUNCTION ops_history_lock();

CREATE TRIGGER ops_health_checks_no_truncate BEFORE TRUNCATE ON public.ops_health_checks FOR EACH STATEMENT EXECUTE FUNCTION ops_history_lock();

CREATE TRIGGER ops_incidents_lock BEFORE DELETE OR UPDATE ON public.ops_incidents FOR EACH ROW EXECUTE FUNCTION ops_history_lock();

CREATE TRIGGER ops_incidents_no_truncate BEFORE TRUNCATE ON public.ops_incidents FOR EACH STATEMENT EXECUTE FUNCTION ops_history_lock();

CREATE TRIGGER radar_change_events_no_truncate BEFORE TRUNCATE ON public.radar_change_events FOR EACH STATEMENT EXECUTE FUNCTION radar_change_events_immutable();

CREATE TRIGGER radar_change_events_no_update BEFORE DELETE OR UPDATE ON public.radar_change_events FOR EACH ROW EXECUTE FUNCTION radar_change_events_immutable();

CREATE TRIGGER radar_change_events_notify AFTER INSERT ON public.radar_change_events FOR EACH ROW EXECUTE FUNCTION notify_on_change_event();

CREATE TRIGGER radar_change_events_team_webhook AFTER INSERT ON public.radar_change_events FOR EACH ROW EXECUTE FUNCTION team_webhook_enqueue();

CREATE TRIGGER home_layout_write_guard BEFORE INSERT OR DELETE OR UPDATE ON public.radar_config FOR EACH ROW EXECUTE FUNCTION home_layout_write_guard();

CREATE TRIGGER perm_categories_sync AFTER INSERT OR UPDATE ON public.radar_config FOR EACH ROW EXECUTE FUNCTION perm_categories_sync_trigger();

CREATE TRIGGER radar_config_activity AFTER INSERT OR DELETE OR UPDATE ON public.radar_config FOR EACH ROW EXECUTE FUNCTION log_radar_change();

CREATE TRIGGER radar_config_restore_preserve BEFORE INSERT OR UPDATE ON public.radar_config FOR EACH ROW EXECUTE FUNCTION security_settings_restore_preserve();

CREATE TRIGGER radar_config_security_guard BEFORE INSERT OR UPDATE ON public.radar_config FOR EACH ROW EXECUTE FUNCTION security_settings_guard();

CREATE TRIGGER radar_config_validate_logo BEFORE INSERT OR UPDATE ON public.radar_config FOR EACH ROW EXECUTE FUNCTION radar_config_validate_logo();

CREATE TRIGGER radar_current_publication_refresh AFTER INSERT OR UPDATE ON public.radar_current_publication FOR EACH ROW EXECUTE FUNCTION radar_current_publication_refresh();

CREATE TRIGGER radar_items_00_access_state AFTER INSERT ON public.radar_items FOR EACH ROW EXECUTE FUNCTION technology_access_state_on_item();

CREATE TRIGGER radar_items_00_technology_policy BEFORE INSERT OR DELETE OR UPDATE ON public.radar_items FOR EACH ROW EXECUTE FUNCTION technology_item_guard();

CREATE TRIGGER radar_items_01_perm_guard BEFORE INSERT OR DELETE OR UPDATE ON public.radar_items FOR EACH ROW EXECUTE FUNCTION perm_radar_items_guard();

CREATE TRIGGER radar_items_activity AFTER INSERT OR DELETE OR UPDATE ON public.radar_items FOR EACH ROW EXECUTE FUNCTION log_radar_change();

CREATE TRIGGER radar_items_change_event AFTER INSERT OR DELETE OR UPDATE ON public.radar_items FOR EACH ROW EXECUTE FUNCTION radar_items_record_event();

CREATE TRIGGER radar_items_public_sync AFTER INSERT OR DELETE OR UPDATE ON public.radar_items FOR EACH ROW EXECUTE FUNCTION sync_radar_item_public();

CREATE TRIGGER radar_items_review_date AFTER INSERT OR UPDATE OF data ON public.radar_items FOR EACH ROW EXECUTE FUNCTION review_date_from_item();

CREATE TRIGGER radar_items_revision BEFORE UPDATE ON public.radar_items FOR EACH ROW EXECUTE FUNCTION radar_items_bump_revision();

CREATE TRIGGER radar_items_team_hold_notify AFTER UPDATE OF data ON public.radar_items FOR EACH ROW EXECUTE FUNCTION team_usage_hold_notify();

CREATE TRIGGER radar_publication_items_immutable BEFORE DELETE OR UPDATE ON public.radar_publication_items FOR EACH ROW EXECUTE FUNCTION radar_publications_immutable();

CREATE TRIGGER radar_publications_immutable BEFORE DELETE OR UPDATE ON public.radar_publications FOR EACH ROW EXECUTE FUNCTION radar_publications_immutable();

CREATE TRIGGER radar_publications_notify AFTER UPDATE ON public.radar_publications FOR EACH ROW EXECUTE FUNCTION notify_on_publication();

CREATE TRIGGER request_decisions_no_truncate BEFORE TRUNCATE ON public.request_decisions FOR EACH STATEMENT EXECUTE FUNCTION request_decisions_immutable();

CREATE TRIGGER request_decisions_no_update BEFORE DELETE OR UPDATE ON public.request_decisions FOR EACH ROW WHEN ((pg_trigger_depth() < 1)) EXECUTE FUNCTION request_decisions_immutable();

CREATE TRIGGER request_decisions_review_mark AFTER INSERT ON public.request_decisions FOR EACH ROW EXECUTE FUNCTION request_review_mark();

CREATE TRIGGER technology_cycle_limit BEFORE INSERT OR UPDATE ON public.review_cycle_policy FOR EACH ROW EXECUTE FUNCTION technology_cycle_guard();

CREATE TRIGGER review_events_no_change BEFORE DELETE OR UPDATE ON public.review_events FOR EACH ROW EXECUTE FUNCTION review_events_append_only();

CREATE TRIGGER saved_views_audit AFTER INSERT OR DELETE OR UPDATE ON public.saved_views FOR EACH ROW EXECUTE FUNCTION saved_views_audit();

CREATE TRIGGER saved_views_feature_write BEFORE INSERT OR DELETE OR UPDATE ON public.saved_views FOR EACH ROW EXECUTE FUNCTION feature_table_write_gate('saved_views');

CREATE TRIGGER saved_views_touch BEFORE UPDATE ON public.saved_views FOR EACH ROW EXECUTE FUNCTION saved_views_touch();

CREATE TRIGGER security_events_immutable BEFORE DELETE OR UPDATE ON public.security_events FOR EACH ROW EXECUTE FUNCTION security_events_immutable();

CREATE TRIGGER security_events_no_truncate BEFORE TRUNCATE ON public.security_events FOR EACH STATEMENT EXECUTE FUNCTION security_events_immutable();

CREATE TRIGGER security_events_archive_immutable BEFORE DELETE OR UPDATE ON public.security_events_archive FOR EACH ROW EXECUTE FUNCTION security_events_immutable();

CREATE TRIGGER security_events_archive_no_truncate BEFORE TRUNCATE ON public.security_events_archive FOR EACH STATEMENT EXECUTE FUNCTION security_events_immutable();

CREATE TRIGGER security_viewers_feature_write BEFORE INSERT OR DELETE OR UPDATE ON public.security_viewers FOR EACH ROW EXECUTE FUNCTION feature_table_write_gate('security_audit');

CREATE TRIGGER tech_assessment_events_no_update BEFORE DELETE OR UPDATE OR TRUNCATE ON public.tech_assessment_events FOR EACH STATEMENT EXECUTE FUNCTION assessment_events_immutable();

CREATE TRIGGER assessment_review_date AFTER INSERT OR UPDATE OF next_review_date ON public.tech_assessments FOR EACH ROW EXECUTE FUNCTION review_date_from_assessment();

CREATE TRIGGER assessment_review_limit BEFORE INSERT OR UPDATE ON public.tech_assessments FOR EACH ROW EXECUTE FUNCTION technology_review_guard();

CREATE TRIGGER tech_assessments_webhook AFTER UPDATE OF status ON public.tech_assessments FOR EACH ROW EXECUTE FUNCTION webhook_assessment_enqueue();

CREATE TRIGGER technology_requests_01_perm_guard BEFORE INSERT ON public.technology_requests FOR EACH ROW EXECUTE FUNCTION perm_requests_guard();

CREATE TRIGGER technology_requests_defaults BEFORE INSERT OR UPDATE ON public.technology_requests FOR EACH ROW EXECUTE FUNCTION technology_requests_defaults();

CREATE TRIGGER technology_requests_notify_stage_f5 AFTER UPDATE OF stage, status ON public.technology_requests FOR EACH ROW EXECUTE FUNCTION notify_request_stage_change_f5();

CREATE TRIGGER technology_requests_track_notify AFTER INSERT OR UPDATE ON public.technology_requests FOR EACH ROW EXECUTE FUNCTION request_track_notify();

CREATE TRIGGER technology_requests_webhook AFTER INSERT OR UPDATE OF status ON public.technology_requests FOR EACH ROW EXECUTE FUNCTION webhook_request_enqueue();

CREATE TRIGGER technology_receipts_immutable BEFORE DELETE OR UPDATE ON public.technology_review_receipts FOR EACH ROW EXECUTE FUNCTION review_events_append_only();

CREATE TRIGGER stewardship_00_review_date BEFORE INSERT ON public.technology_stewardship FOR EACH ROW EXECUTE FUNCTION review_date_from_stewardship();

CREATE TRIGGER stewardship_review_date AFTER INSERT OR UPDATE OF next_review ON public.technology_stewardship FOR EACH ROW EXECUTE FUNCTION review_date_from_stewardship();

CREATE TRIGGER technology_review_limit BEFORE INSERT OR UPDATE ON public.technology_stewardship FOR EACH ROW EXECUTE FUNCTION technology_review_guard();

CREATE TRIGGER follows_service_write BEFORE INSERT OR DELETE OR UPDATE ON public.user_follows FOR EACH ROW EXECUTE FUNCTION feature_table_write_gate('follows');

CREATE TRIGGER user_roles_audit AFTER INSERT OR DELETE OR UPDATE ON public.user_roles FOR EACH ROW EXECUTE FUNCTION log_role_change();

CREATE TRIGGER user_roles_guard_last_admin BEFORE DELETE OR UPDATE ON public.user_roles FOR EACH ROW EXECUTE FUNCTION guard_last_admin();

CREATE TRIGGER ops_capture_webhook_failure AFTER INSERT OR UPDATE OF status, last_error ON public.webhook_deliveries FOR EACH ROW EXECUTE FUNCTION ops_capture_integration_failure();

ALTER TABLE public.admin_activity ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.admin_bootstrap ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.admin_change_reviews ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.admin_credential_requests ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.ai_account_blocks ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.ai_block_history ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.ai_budget_settings ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.ai_model_prices ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.ai_price_versions ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.ai_provider_settings ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.ai_security_events ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.ai_suggestion_requests ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.ai_suggestions ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.ai_trends_requests ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.ai_trends_state ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.ai_usage ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.ai_usage_blocked ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.api_keys ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.api_rate_limits ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.assessment_criteria ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.assistant_logs ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.committee_actions ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.committee_agenda_items ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.committee_attendance ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.committee_circulations ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.committee_comments ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.committee_managers ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.committee_meetings ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.committee_members ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.committee_minutes ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.committee_pack_emails ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.committee_recusals ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.committee_settings ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.committee_votes ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.demo_snapshots ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.dependency_advisories ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.dependency_ingest_nonces ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.dependency_monitor_settings ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.dependency_scan_reports ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.digest_email_sends ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.editor_quadrants ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.email_server_settings ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.evaluation_reminder_email_sends ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.evaluation_reminder_runs ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.evaluation_reminder_settings ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.external_references ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.feature_flag_events ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.feature_flags ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.feature_registry ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.governance_policy ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.integration_connectors ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.item_comments ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.notification_outbox ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.notification_preferences ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.ops_error_daily ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.ops_error_groups ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.ops_health_checks ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.ops_incidents ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.ops_service_state ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.ops_services ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.perm_audit ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.perm_group_members ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.perm_group_quadrants ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.perm_group_technologies ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.perm_groups ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.perm_service_grants ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.perm_services ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.perm_user_quadrants ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.perm_user_technologies ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.radar_analytics_salt ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.radar_change_events ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.radar_config ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.radar_current_publication ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.radar_event_daily ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.radar_event_hourly ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.radar_event_limits ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.radar_event_visitors ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.radar_events ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.radar_item_daily ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.radar_items ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.radar_items_public ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.radar_publication_items ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.radar_publications ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.radar_publish_policy ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.radar_replace_ops ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.radar_search_miss_dismissals ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.radar_search_misses ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.radar_snapshots ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.request_assignments ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.request_decisions ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.request_review_marks ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.request_tracking_settings ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.request_update_email_sends ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.review_cycle_policy ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.review_events ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.saved_views ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.security_events ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.security_events_archive ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.security_setting_reviews ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.security_viewers ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.team_usage ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.team_usage_events ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.team_webhook_queue ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.team_webhooks ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.teams ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.tech_assessment_events ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.tech_assessment_scores ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.tech_assessments ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.tech_feedback ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.tech_feedback_salt ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.tech_feedback_settings ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.tech_feedback_summary_runs ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.technology_access_state ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.technology_cybersecurity_grants ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.technology_requests ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.technology_review_receipts ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.technology_stewardship ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.user_follows ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.webhook_channels ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.webhook_deliveries ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins read activity" ON public.admin_activity AS PERMISSIVE FOR SELECT TO authenticated USING (has_role(( SELECT auth.uid() AS uid), 'admin'::app_role));

CREATE POLICY "Admins read change reviews" ON public.admin_change_reviews AS PERMISSIVE FOR SELECT TO authenticated USING (has_role(( SELECT auth.uid() AS uid), 'admin'::app_role));

CREATE POLICY "Active admins read credential requests" ON public.admin_credential_requests AS PERMISSIVE FOR SELECT TO authenticated USING (is_active_admin(( SELECT auth.uid() AS uid)));

CREATE POLICY "Admins read AI account blocks" ON public.ai_account_blocks AS PERMISSIVE FOR SELECT TO authenticated USING (is_active_admin(( SELECT auth.uid() AS uid)));

CREATE POLICY "Admins read AI block history" ON public.ai_block_history AS PERMISSIVE FOR SELECT TO authenticated USING (is_active_admin(( SELECT auth.uid() AS uid)));

CREATE POLICY "Admins read model prices" ON public.ai_model_prices AS PERMISSIVE FOR SELECT TO authenticated USING (is_active_admin(( SELECT auth.uid() AS uid)));

CREATE POLICY ai_price_admin_read ON public.ai_price_versions AS PERMISSIVE FOR SELECT TO authenticated USING ((is_active_admin(( SELECT auth.uid() AS uid)) AND feature_enabled('ai'::text)));

CREATE POLICY "Admins read AI security events" ON public.ai_security_events AS PERMISSIVE FOR SELECT TO authenticated USING (is_active_admin(( SELECT auth.uid() AS uid)));

CREATE POLICY "Committee reads AI drafts" ON public.ai_suggestions AS PERMISSIVE FOR SELECT TO authenticated USING (can_edit_items(( SELECT auth.uid() AS uid)));

CREATE POLICY "Admins read ai usage" ON public.ai_usage AS PERMISSIVE FOR SELECT TO authenticated USING ((is_active_admin(( SELECT auth.uid() AS uid)) AND feature_enabled('ai'::text)));

CREATE POLICY "Admins read ai blocks" ON public.ai_usage_blocked AS PERMISSIVE FOR SELECT TO authenticated USING (has_role(( SELECT auth.uid() AS uid), 'admin'::app_role));

CREATE POLICY api_keys_admin_read ON public.api_keys AS PERMISSIVE FOR SELECT TO authenticated USING (has_role(( SELECT auth.uid() AS uid), 'admin'::app_role));

CREATE POLICY assessment_criteria_read ON public.assessment_criteria AS PERMISSIVE FOR SELECT TO authenticated USING ((has_role(( SELECT auth.uid() AS uid), 'admin'::app_role) OR has_role(( SELECT auth.uid() AS uid), 'editor'::app_role) OR has_role(( SELECT auth.uid() AS uid), 'viewer'::app_role)));

CREATE POLICY feature_service_read ON public.assessment_criteria AS RESTRICTIVE FOR SELECT TO anon, authenticated USING (feature_allowed('assessments'::text, ( SELECT auth.uid() AS uid)));

CREATE POLICY "Admins read assistant logs" ON public.assistant_logs AS PERMISSIVE FOR SELECT TO authenticated USING (has_role(( SELECT auth.uid() AS uid), 'admin'::app_role));

CREATE POLICY "Committee reads actions" ON public.committee_actions AS PERMISSIVE FOR SELECT TO authenticated USING (committee_access());

CREATE POLICY "Committee reads agenda" ON public.committee_agenda_items AS PERMISSIVE FOR SELECT TO authenticated USING (committee_access());

CREATE POLICY "Committee reads attendance" ON public.committee_attendance AS PERMISSIVE FOR SELECT TO authenticated USING (committee_access());

CREATE POLICY "Committee reads circulations" ON public.committee_circulations AS PERMISSIVE FOR SELECT TO authenticated USING (committee_access());

CREATE POLICY "Committee reads comments" ON public.committee_comments AS PERMISSIVE FOR SELECT TO authenticated USING (committee_access());

CREATE POLICY "Admins and self read committee managers" ON public.committee_managers AS PERMISSIVE FOR SELECT TO authenticated USING ((committee_access() AND ((user_id = ( SELECT auth.uid() AS uid)) OR is_active_admin(( SELECT auth.uid() AS uid)))));

CREATE POLICY "Committee reads meetings" ON public.committee_meetings AS PERMISSIVE FOR SELECT TO authenticated USING (committee_access());

CREATE POLICY "Committee reads members" ON public.committee_members AS PERMISSIVE FOR SELECT TO authenticated USING (committee_access());

CREATE POLICY "Committee reads minutes drafts" ON public.committee_minutes AS PERMISSIVE FOR SELECT TO authenticated USING (committee_access());

CREATE POLICY "Committee reads pack email claims" ON public.committee_pack_emails AS PERMISSIVE FOR SELECT TO authenticated USING (committee_access());

CREATE POLICY "Committee reads recusals" ON public.committee_recusals AS PERMISSIVE FOR SELECT TO authenticated USING (committee_access());

CREATE POLICY "Committee reads settings" ON public.committee_settings AS PERMISSIVE FOR SELECT TO authenticated USING (committee_access());

CREATE POLICY "Committee reads votes" ON public.committee_votes AS PERMISSIVE FOR SELECT TO authenticated USING (committee_access());

CREATE POLICY demo_snapshots_admin_read ON public.demo_snapshots AS PERMISSIVE FOR SELECT TO authenticated USING ((is_active_admin(( SELECT auth.uid() AS uid)) AND feature_allowed('demo_data'::text, ( SELECT auth.uid() AS uid))));

CREATE POLICY "Own or admin can read quadrant scope" ON public.editor_quadrants AS PERMISSIVE FOR SELECT TO authenticated USING (((user_id = ( SELECT auth.uid() AS uid)) OR is_active_admin(( SELECT auth.uid() AS uid))));

CREATE POLICY evaluation_runs_admin ON public.evaluation_reminder_runs AS PERMISSIVE FOR SELECT TO authenticated USING (is_active_admin(( SELECT auth.uid() AS uid)));

CREATE POLICY evaluation_settings_admin ON public.evaluation_reminder_settings AS PERMISSIVE FOR SELECT TO authenticated USING (is_active_admin(( SELECT auth.uid() AS uid)));

CREATE POLICY "Admins delete refs" ON public.external_references AS PERMISSIVE FOR DELETE TO authenticated USING (is_active_admin(( SELECT auth.uid() AS uid)));

CREATE POLICY "Admins review refs" ON public.external_references AS PERMISSIVE FOR UPDATE TO authenticated USING (is_active_admin(( SELECT auth.uid() AS uid))) WITH CHECK (is_active_admin(( SELECT auth.uid() AS uid)));

CREATE POLICY "Editors propose refs" ON public.external_references AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((can_edit_items(( SELECT auth.uid() AS uid)) AND (status = 'pending'::text) AND (approved_by IS NULL) AND (created_by = ( SELECT auth.uid() AS uid))));

CREATE POLICY "Role holders read approved refs, admins all" ON public.external_references AS PERMISSIVE FOR SELECT TO authenticated USING ((((status = 'approved'::text) AND can_edit_items(( SELECT auth.uid() AS uid))) OR is_active_admin(( SELECT auth.uid() AS uid))));

CREATE POLICY feature_service_read ON public.external_references AS RESTRICTIVE FOR SELECT TO anon, authenticated USING (feature_allowed('integrations_center'::text, ( SELECT auth.uid() AS uid)));

CREATE POLICY feature_event_admin_read ON public.feature_flag_events AS PERMISSIVE FOR SELECT TO authenticated USING (is_active_admin(( SELECT auth.uid() AS uid)));

CREATE POLICY feature_flags_realtime_read_signed_in ON public.feature_flags AS PERMISSIVE FOR SELECT TO authenticated USING ((( SELECT auth.uid() AS uid) IS NOT NULL));

CREATE POLICY feature_flags_realtime_read_visitors ON public.feature_flags AS PERMISSIVE FOR SELECT TO anon USING ((audience = 'everyone'::text));

CREATE POLICY feature_registry_active_admin_read ON public.feature_registry AS PERMISSIVE FOR SELECT TO authenticated USING (is_active_admin(( SELECT auth.uid() AS uid)));

CREATE POLICY "Signed-in read governance policy" ON public.governance_policy AS PERMISSIVE FOR SELECT TO authenticated USING ((has_role(( SELECT auth.uid() AS uid), 'admin'::app_role) OR has_role(( SELECT auth.uid() AS uid), 'editor'::app_role) OR has_role(( SELECT auth.uid() AS uid), 'viewer'::app_role)));

CREATE POLICY "Admins read connectors" ON public.integration_connectors AS PERMISSIVE FOR SELECT TO authenticated USING (is_active_admin(( SELECT auth.uid() AS uid)));

CREATE POLICY "Admins update connectors" ON public.integration_connectors AS PERMISSIVE FOR UPDATE TO authenticated USING (is_active_admin(( SELECT auth.uid() AS uid))) WITH CHECK (is_active_admin(( SELECT auth.uid() AS uid)));

CREATE POLICY feature_service_read ON public.integration_connectors AS RESTRICTIVE FOR SELECT TO anon, authenticated USING (feature_allowed('integrations_center'::text, ( SELECT auth.uid() AS uid)));

CREATE POLICY item_comments_read ON public.item_comments AS PERMISSIVE FOR SELECT TO authenticated USING (((hidden_by IS NULL) OR (user_id = ( SELECT auth.uid() AS uid)) OR is_active_admin(( SELECT auth.uid() AS uid))));

CREATE POLICY "Admins read outbox" ON public.notification_outbox AS PERMISSIVE FOR SELECT TO authenticated USING (is_active_admin(( SELECT auth.uid() AS uid)));

CREATE POLICY "Own prefs insert" ON public.notification_preferences AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((user_id = ( SELECT auth.uid() AS uid)));

CREATE POLICY "Own prefs read" ON public.notification_preferences AS PERMISSIVE FOR SELECT TO authenticated USING ((user_id = ( SELECT auth.uid() AS uid)));

CREATE POLICY "Own prefs update" ON public.notification_preferences AS PERMISSIVE FOR UPDATE TO authenticated USING ((user_id = ( SELECT auth.uid() AS uid))) WITH CHECK ((user_id = ( SELECT auth.uid() AS uid)));

CREATE POLICY "Own notifications" ON public.notifications AS PERMISSIVE FOR SELECT TO authenticated USING ((user_id = ( SELECT auth.uid() AS uid)));

CREATE POLICY feature_service_read ON public.notifications AS RESTRICTIVE FOR SELECT TO anon, authenticated USING (feature_allowed('follows'::text, ( SELECT auth.uid() AS uid)));

CREATE POLICY "perm audit admin" ON public.perm_audit AS PERMISSIVE FOR SELECT TO authenticated USING (is_active_admin(( SELECT auth.uid() AS uid)));

CREATE POLICY "perm members own or admin" ON public.perm_group_members AS PERMISSIVE FOR SELECT TO authenticated USING (((user_id = ( SELECT auth.uid() AS uid)) OR is_active_admin(( SELECT auth.uid() AS uid))));

CREATE POLICY "perm group quadrants admin" ON public.perm_group_quadrants AS PERMISSIVE FOR SELECT TO authenticated USING (is_active_admin(( SELECT auth.uid() AS uid)));

CREATE POLICY "perm group tech admin" ON public.perm_group_technologies AS PERMISSIVE FOR SELECT TO authenticated USING (is_active_admin(( SELECT auth.uid() AS uid)));

CREATE POLICY "perm groups readable" ON public.perm_groups AS PERMISSIVE FOR SELECT TO authenticated USING ((is_active_admin(( SELECT auth.uid() AS uid)) OR (EXISTS ( SELECT 1
   FROM perm_group_members m
  WHERE ((m.group_id = perm_groups.id) AND (m.user_id = ( SELECT auth.uid() AS uid)))))));

CREATE POLICY "perm service grants own or admin" ON public.perm_service_grants AS PERMISSIVE FOR SELECT TO authenticated USING ((((subject_type = 'user'::text) AND (subject_id = ( SELECT auth.uid() AS uid))) OR is_active_admin(( SELECT auth.uid() AS uid))));

CREATE POLICY "perm services readable" ON public.perm_services AS PERMISSIVE FOR SELECT TO authenticated USING (true);

CREATE POLICY "perm user quadrants own or admin" ON public.perm_user_quadrants AS PERMISSIVE FOR SELECT TO authenticated USING (((user_id = ( SELECT auth.uid() AS uid)) OR is_active_admin(( SELECT auth.uid() AS uid))));

CREATE POLICY "perm user tech own or admin" ON public.perm_user_technologies AS PERMISSIVE FOR SELECT TO authenticated USING (((user_id = ( SELECT auth.uid() AS uid)) OR is_active_admin(( SELECT auth.uid() AS uid))));

CREATE POLICY "Admins and editors read change events" ON public.radar_change_events AS PERMISSIVE FOR SELECT TO authenticated USING (can_edit_items(( SELECT auth.uid() AS uid)));

CREATE POLICY "Role holders read trends" ON public.radar_change_events AS PERMISSIVE FOR SELECT TO authenticated USING ((has_role(( SELECT auth.uid() AS uid), 'admin'::app_role) OR has_role(( SELECT auth.uid() AS uid), 'editor'::app_role) OR has_role(( SELECT auth.uid() AS uid), 'viewer'::app_role)));

CREATE POLICY "Admins delete config" ON public.radar_config AS PERMISSIVE FOR DELETE TO authenticated USING (has_role(( SELECT auth.uid() AS uid), 'admin'::app_role));

CREATE POLICY "Admins insert config" ON public.radar_config AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK (has_role(( SELECT auth.uid() AS uid), 'admin'::app_role));

CREATE POLICY "Admins update config" ON public.radar_config AS PERMISSIVE FOR UPDATE TO authenticated USING (has_role(( SELECT auth.uid() AS uid), 'admin'::app_role)) WITH CHECK (has_role(( SELECT auth.uid() AS uid), 'admin'::app_role));

CREATE POLICY "Role holders view config" ON public.radar_config AS PERMISSIVE FOR SELECT TO authenticated USING (is_role_holder(( SELECT auth.uid() AS uid)));

CREATE POLICY home_layout_private_read ON public.radar_config AS RESTRICTIVE FOR SELECT TO authenticated USING (((key <> 'homeLayout'::text) OR is_active_admin(( SELECT auth.uid() AS uid))));

CREATE POLICY "Current edition pointer is public" ON public.radar_current_publication AS PERMISSIVE FOR SELECT TO authenticated, anon USING ((EXISTS ( SELECT 1
   FROM radar_publications p
  WHERE ((p.id = radar_current_publication.publication_id) AND (p.status = 'published'::text)))));

CREATE POLICY "Admins read daily analytics" ON public.radar_event_daily AS PERMISSIVE FOR SELECT TO authenticated USING (has_role(( SELECT auth.uid() AS uid), 'admin'::app_role));

CREATE POLICY "Admins read events" ON public.radar_events AS PERMISSIVE FOR SELECT TO authenticated USING (has_role(( SELECT auth.uid() AS uid), 'admin'::app_role));

CREATE POLICY "Role holders view items" ON public.radar_items AS PERMISSIVE FOR SELECT TO authenticated USING (is_role_holder(( SELECT auth.uid() AS uid)));

CREATE POLICY "Anyone can view published items" ON public.radar_items_public AS PERMISSIVE FOR SELECT TO authenticated, anon USING (((data ? 'name'::text) AND (data ? 'ring'::text)));

CREATE POLICY "Users read published or admin draft items" ON public.radar_publication_items AS PERMISSIVE FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM radar_publications p
  WHERE ((p.id = radar_publication_items.publication_id) AND ((p.status = 'published'::text) OR has_role(( SELECT auth.uid() AS uid), 'admin'::app_role))))));

CREATE POLICY "Visitors read published edition items" ON public.radar_publication_items AS PERMISSIVE FOR SELECT TO anon USING ((EXISTS ( SELECT 1
   FROM radar_publications p
  WHERE ((p.id = radar_publication_items.publication_id) AND (p.status = 'published'::text)))));

CREATE POLICY "Users read published or admin drafts" ON public.radar_publications AS PERMISSIVE FOR SELECT TO authenticated USING (((status = 'published'::text) OR has_role(( SELECT auth.uid() AS uid), 'admin'::app_role)));

CREATE POLICY "Visitors read published editions" ON public.radar_publications AS PERMISSIVE FOR SELECT TO anon USING ((status = 'published'::text));

CREATE POLICY "Anyone reads publish policy" ON public.radar_publish_policy AS PERMISSIVE FOR SELECT TO authenticated, anon USING ((id = 1));

CREATE POLICY "Admins read snapshots" ON public.radar_snapshots AS PERMISSIVE FOR SELECT TO authenticated USING (has_role(( SELECT auth.uid() AS uid), 'admin'::app_role));

CREATE POLICY "Request participants read assignments" ON public.request_assignments AS PERMISSIVE FOR SELECT TO authenticated USING (can_access_request(( SELECT auth.uid() AS uid), request_id));

CREATE POLICY feature_service_read ON public.request_assignments AS RESTRICTIVE FOR SELECT TO anon, authenticated USING (feature_allowed('requests'::text, ( SELECT auth.uid() AS uid)));

CREATE POLICY "Request participants read decisions" ON public.request_decisions AS PERMISSIVE FOR SELECT TO authenticated USING (can_access_request(( SELECT auth.uid() AS uid), request_id));

CREATE POLICY feature_service_read ON public.request_decisions AS RESTRICTIVE FOR SELECT TO anon, authenticated USING (feature_allowed('requests'::text, ( SELECT auth.uid() AS uid)));

CREATE POLICY "Role holders read cycles" ON public.review_cycle_policy AS PERMISSIVE FOR SELECT TO authenticated USING (is_role_holder(( SELECT auth.uid() AS uid)));

CREATE POLICY "Role holders read review events" ON public.review_events AS PERMISSIVE FOR SELECT TO authenticated USING (is_role_holder(( SELECT auth.uid() AS uid)));

CREATE POLICY "Create own views; only admins share" ON public.saved_views AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK (((owner_id = ( SELECT auth.uid() AS uid)) AND ((NOT shared) OR is_active_admin(( SELECT auth.uid() AS uid)))));

CREATE POLICY "Delete own views or admins delete shared" ON public.saved_views AS PERMISSIVE FOR DELETE TO authenticated USING (((owner_id = ( SELECT auth.uid() AS uid)) OR (shared AND is_active_admin(( SELECT auth.uid() AS uid)))));

CREATE POLICY "Edit own views or admins edit shared" ON public.saved_views AS PERMISSIVE FOR UPDATE TO authenticated USING (((owner_id = ( SELECT auth.uid() AS uid)) OR (shared AND is_active_admin(( SELECT auth.uid() AS uid))))) WITH CHECK ((((owner_id = ( SELECT auth.uid() AS uid)) OR is_active_admin(( SELECT auth.uid() AS uid))) AND ((NOT shared) OR is_active_admin(( SELECT auth.uid() AS uid)))));

CREATE POLICY "Read own or shared views" ON public.saved_views AS PERMISSIVE FOR SELECT TO authenticated USING ((((owner_id = ( SELECT auth.uid() AS uid)) AND is_not_suspended(( SELECT auth.uid() AS uid))) OR (shared AND is_role_holder(( SELECT auth.uid() AS uid)))));

CREATE POLICY "Admins and self read security viewers" ON public.security_viewers AS PERMISSIVE FOR SELECT TO authenticated USING ((security_access() AND ((user_id = ( SELECT auth.uid() AS uid)) OR is_active_admin(( SELECT auth.uid() AS uid)))));

CREATE POLICY team_usage_read ON public.team_usage AS PERMISSIVE FOR SELECT TO authenticated USING ((( SELECT auth.uid() AS uid) IS NOT NULL));

CREATE POLICY team_usage_events_read ON public.team_usage_events AS PERMISSIVE FOR SELECT TO authenticated USING (is_active_admin(( SELECT auth.uid() AS uid)));

CREATE POLICY teams_read ON public.teams AS PERMISSIVE FOR SELECT TO authenticated USING ((( SELECT auth.uid() AS uid) IS NOT NULL));

CREATE POLICY feature_service_read ON public.tech_assessment_events AS RESTRICTIVE FOR SELECT TO anon, authenticated USING (feature_allowed('assessments'::text, ( SELECT auth.uid() AS uid)));

CREATE POLICY tech_assessment_events_read ON public.tech_assessment_events AS PERMISSIVE FOR SELECT TO authenticated USING ((has_role(( SELECT auth.uid() AS uid), 'admin'::app_role) OR has_role(( SELECT auth.uid() AS uid), 'editor'::app_role) OR has_role(( SELECT auth.uid() AS uid), 'viewer'::app_role)));

CREATE POLICY feature_service_read ON public.tech_assessment_scores AS RESTRICTIVE FOR SELECT TO anon, authenticated USING (feature_allowed('assessments'::text, ( SELECT auth.uid() AS uid)));

CREATE POLICY tech_assessment_scores_read ON public.tech_assessment_scores AS PERMISSIVE FOR SELECT TO authenticated USING ((has_role(( SELECT auth.uid() AS uid), 'admin'::app_role) OR has_role(( SELECT auth.uid() AS uid), 'editor'::app_role) OR has_role(( SELECT auth.uid() AS uid), 'viewer'::app_role)));

CREATE POLICY feature_service_read ON public.tech_assessments AS RESTRICTIVE FOR SELECT TO anon, authenticated USING (feature_allowed('assessments'::text, ( SELECT auth.uid() AS uid)));

CREATE POLICY tech_assessments_read ON public.tech_assessments AS PERMISSIVE FOR SELECT TO authenticated USING ((has_role(( SELECT auth.uid() AS uid), 'admin'::app_role) OR has_role(( SELECT auth.uid() AS uid), 'editor'::app_role) OR has_role(( SELECT auth.uid() AS uid), 'viewer'::app_role)));

CREATE POLICY "Own access metadata or admin" ON public.technology_access_state AS PERMISSIVE FOR SELECT TO authenticated USING (((owner_id = ( SELECT auth.uid() AS uid)) OR is_active_admin(( SELECT auth.uid() AS uid))));

CREATE POLICY "Own cybersecurity grant or admin" ON public.technology_cybersecurity_grants AS PERMISSIVE FOR SELECT TO authenticated USING (((user_id = ( SELECT auth.uid() AS uid)) OR is_active_admin(( SELECT auth.uid() AS uid))));

CREATE POLICY "Committee members read requests" ON public.technology_requests AS PERMISSIVE FOR SELECT TO authenticated USING (can_edit_items(( SELECT auth.uid() AS uid)));

CREATE POLICY "Owners and admins read requests" ON public.technology_requests AS PERMISSIVE FOR SELECT TO authenticated USING (((user_id = ( SELECT auth.uid() AS uid)) OR has_role(( SELECT auth.uid() AS uid), 'admin'::app_role)));

CREATE POLICY feature_service_read ON public.technology_requests AS RESTRICTIVE FOR SELECT TO anon, authenticated USING (feature_allowed('requests'::text, ( SELECT auth.uid() AS uid)));

CREATE POLICY "Role holders read stewardship" ON public.technology_stewardship AS PERMISSIVE FOR SELECT TO authenticated USING (is_role_holder(( SELECT auth.uid() AS uid)));

CREATE POLICY "Own follows insert" ON public.user_follows AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((user_id = ( SELECT auth.uid() AS uid)));

CREATE POLICY "Own follows read" ON public.user_follows AS PERMISSIVE FOR SELECT TO authenticated USING ((user_id = ( SELECT auth.uid() AS uid)));

CREATE POLICY "Own follows update" ON public.user_follows AS PERMISSIVE FOR UPDATE TO authenticated USING ((user_id = ( SELECT auth.uid() AS uid))) WITH CHECK ((user_id = ( SELECT auth.uid() AS uid)));

CREATE POLICY feature_service_read ON public.user_follows AS RESTRICTIVE FOR SELECT TO anon, authenticated USING (feature_allowed('follows'::text, ( SELECT auth.uid() AS uid)));

CREATE POLICY "Users read own roles" ON public.user_roles AS PERMISSIVE FOR SELECT TO authenticated USING (((user_id = ( SELECT auth.uid() AS uid)) OR has_role(( SELECT auth.uid() AS uid), 'admin'::app_role)));

CREATE POLICY "Request participants read attachments" ON storage.objects AS PERMISSIVE FOR SELECT TO authenticated USING (((bucket_id = 'request-attachments'::text) AND can_access_request_path(auth.uid(), name)));

CREATE POLICY "Request participants upload attachments" ON storage.objects AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK (((bucket_id = 'request-attachments'::text) AND can_access_request_path(auth.uid(), name) AND (lower(name) ~ '\.(pdf|png|jpe?g|webp|gif|txt|csv|docx|xlsx|pptx)$'::text)));

CREATE POLICY "branding admin delete" ON storage.objects AS PERMISSIVE FOR DELETE TO authenticated USING (((bucket_id = 'branding'::text) AND is_active_admin(auth.uid())));

CREATE POLICY "branding admin insert" ON storage.objects AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK (((bucket_id = 'branding'::text) AND is_active_admin(auth.uid()) AND (name ~ '^logo-[a-z0-9-]{8,64}\.(png|jpe?g|webp)$'::text)));

CREATE POLICY "branding admin read" ON storage.objects AS PERMISSIVE FOR SELECT TO authenticated USING (((bucket_id = 'branding'::text) AND is_active_admin(auth.uid())));

CREATE POLICY "branding admin update" ON storage.objects AS PERMISSIVE FOR UPDATE TO authenticated USING (((bucket_id = 'branding'::text) AND is_active_admin(auth.uid()))) WITH CHECK (((bucket_id = 'branding'::text) AND is_active_admin(auth.uid()) AND (name ~ '^logo-[a-z0-9-]{8,64}\.(png|jpe?g|webp)$'::text)));

REVOKE ALL ON TABLE public.admin_activity FROM PUBLIC, anon, authenticated, service_role; GRANT MAINTAIN, SELECT ON TABLE public.admin_activity TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.admin_activity TO service_role;

REVOKE ALL ON TABLE public.admin_bootstrap FROM PUBLIC, anon, authenticated, service_role; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.admin_bootstrap TO service_role;

REVOKE ALL ON TABLE public.admin_change_reviews FROM PUBLIC, anon, authenticated, service_role; GRANT MAINTAIN ON TABLE public.admin_change_reviews TO anon; GRANT MAINTAIN, SELECT ON TABLE public.admin_change_reviews TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.admin_change_reviews TO service_role;

REVOKE ALL ON TABLE public.admin_credential_requests FROM PUBLIC, anon, authenticated, service_role; GRANT MAINTAIN, SELECT ON TABLE public.admin_credential_requests TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.admin_credential_requests TO service_role;

REVOKE ALL ON TABLE public.ai_account_blocks FROM PUBLIC, anon, authenticated, service_role; GRANT MAINTAIN ON TABLE public.ai_account_blocks TO anon; GRANT MAINTAIN, SELECT ON TABLE public.ai_account_blocks TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.ai_account_blocks TO service_role;

REVOKE ALL ON TABLE public.ai_block_history FROM PUBLIC, anon, authenticated, service_role; GRANT MAINTAIN ON TABLE public.ai_block_history TO anon; GRANT MAINTAIN, SELECT ON TABLE public.ai_block_history TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.ai_block_history TO service_role;

REVOKE ALL ON TABLE public.ai_budget_settings FROM PUBLIC, anon, authenticated, service_role; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.ai_budget_settings TO service_role;

REVOKE ALL ON TABLE public.ai_model_prices FROM PUBLIC, anon, authenticated, service_role; GRANT SELECT ON TABLE public.ai_model_prices TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.ai_model_prices TO service_role;

REVOKE ALL ON TABLE public.ai_price_versions FROM PUBLIC, anon, authenticated, service_role; GRANT SELECT ON TABLE public.ai_price_versions TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.ai_price_versions TO service_role;

REVOKE ALL ON TABLE public.ai_provider_settings FROM PUBLIC, anon, authenticated, service_role; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.ai_provider_settings TO service_role;

REVOKE ALL ON TABLE public.ai_security_events FROM PUBLIC, anon, authenticated, service_role; GRANT MAINTAIN ON TABLE public.ai_security_events TO anon; GRANT MAINTAIN, SELECT ON TABLE public.ai_security_events TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.ai_security_events TO service_role;

REVOKE ALL ON TABLE public.ai_suggestion_requests FROM PUBLIC, anon, authenticated, service_role; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.ai_suggestion_requests TO service_role;

REVOKE ALL ON TABLE public.ai_suggestions FROM PUBLIC, anon, authenticated, service_role; GRANT MAINTAIN ON TABLE public.ai_suggestions TO anon; GRANT MAINTAIN, SELECT ON TABLE public.ai_suggestions TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.ai_suggestions TO service_role;

REVOKE ALL ON TABLE public.ai_trends_requests FROM PUBLIC, anon, authenticated, service_role; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.ai_trends_requests TO service_role;

REVOKE ALL ON TABLE public.ai_trends_state FROM PUBLIC, anon, authenticated, service_role; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.ai_trends_state TO service_role;

REVOKE ALL ON TABLE public.ai_usage FROM PUBLIC, anon, authenticated, service_role; GRANT SELECT ON TABLE public.ai_usage TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.ai_usage TO service_role;

REVOKE ALL ON TABLE public.ai_usage_blocked FROM PUBLIC, anon, authenticated, service_role; GRANT SELECT ON TABLE public.ai_usage_blocked TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.ai_usage_blocked TO service_role;

REVOKE ALL ON TABLE public.api_keys FROM PUBLIC, anon, authenticated, service_role; GRANT MAINTAIN ON TABLE public.api_keys TO anon; GRANT MAINTAIN, SELECT ON TABLE public.api_keys TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.api_keys TO service_role;

REVOKE ALL ON TABLE public.api_rate_limits FROM PUBLIC, anon, authenticated, service_role; GRANT MAINTAIN ON TABLE public.api_rate_limits TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.api_rate_limits TO service_role;

REVOKE ALL ON TABLE public.assessment_criteria FROM PUBLIC, anon, authenticated, service_role; GRANT MAINTAIN ON TABLE public.assessment_criteria TO anon; GRANT MAINTAIN, SELECT ON TABLE public.assessment_criteria TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.assessment_criteria TO service_role;

REVOKE ALL ON TABLE public.assistant_logs FROM PUBLIC, anon, authenticated, service_role; GRANT MAINTAIN, SELECT ON TABLE public.assistant_logs TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.assistant_logs TO service_role;

REVOKE ALL ON TABLE public.committee_actions FROM PUBLIC, anon, authenticated, service_role; GRANT SELECT ON TABLE public.committee_actions TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.committee_actions TO service_role;

REVOKE ALL ON TABLE public.committee_agenda_items FROM PUBLIC, anon, authenticated, service_role; GRANT SELECT ON TABLE public.committee_agenda_items TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.committee_agenda_items TO service_role;

REVOKE ALL ON TABLE public.committee_attendance FROM PUBLIC, anon, authenticated, service_role; GRANT SELECT ON TABLE public.committee_attendance TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.committee_attendance TO service_role;

REVOKE ALL ON TABLE public.committee_circulations FROM PUBLIC, anon, authenticated, service_role; GRANT SELECT ON TABLE public.committee_circulations TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.committee_circulations TO service_role;

REVOKE ALL ON TABLE public.committee_comments FROM PUBLIC, anon, authenticated, service_role; GRANT SELECT ON TABLE public.committee_comments TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.committee_comments TO service_role;

REVOKE ALL ON TABLE public.committee_managers FROM PUBLIC, anon, authenticated, service_role; GRANT SELECT ON TABLE public.committee_managers TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.committee_managers TO service_role;

REVOKE ALL ON TABLE public.committee_meetings FROM PUBLIC, anon, authenticated, service_role; GRANT SELECT ON TABLE public.committee_meetings TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.committee_meetings TO service_role;

REVOKE ALL ON TABLE public.committee_members FROM PUBLIC, anon, authenticated, service_role; GRANT SELECT ON TABLE public.committee_members TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.committee_members TO service_role;

REVOKE ALL ON TABLE public.committee_minutes FROM PUBLIC, anon, authenticated, service_role; GRANT SELECT ON TABLE public.committee_minutes TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.committee_minutes TO service_role;

REVOKE ALL ON TABLE public.committee_pack_emails FROM PUBLIC, anon, authenticated, service_role; GRANT SELECT ON TABLE public.committee_pack_emails TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.committee_pack_emails TO service_role;

REVOKE ALL ON TABLE public.committee_recusals FROM PUBLIC, anon, authenticated, service_role; GRANT SELECT ON TABLE public.committee_recusals TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.committee_recusals TO service_role;

REVOKE ALL ON TABLE public.committee_settings FROM PUBLIC, anon, authenticated, service_role; GRANT SELECT ON TABLE public.committee_settings TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.committee_settings TO service_role;

REVOKE ALL ON TABLE public.committee_votes FROM PUBLIC, anon, authenticated, service_role; GRANT SELECT ON TABLE public.committee_votes TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.committee_votes TO service_role;

REVOKE ALL ON TABLE public.demo_snapshots FROM PUBLIC, anon, authenticated, service_role; GRANT MAINTAIN ON TABLE public.demo_snapshots TO anon; GRANT MAINTAIN, SELECT ON TABLE public.demo_snapshots TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.demo_snapshots TO service_role;

REVOKE ALL ON TABLE public.dependency_advisories FROM PUBLIC, anon, authenticated, service_role; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.dependency_advisories TO service_role;

REVOKE ALL ON TABLE public.dependency_ingest_nonces FROM PUBLIC, anon, authenticated, service_role; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.dependency_ingest_nonces TO service_role;

REVOKE ALL ON TABLE public.dependency_monitor_settings FROM PUBLIC, anon, authenticated, service_role; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.dependency_monitor_settings TO service_role;

REVOKE ALL ON TABLE public.dependency_scan_reports FROM PUBLIC, anon, authenticated, service_role; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.dependency_scan_reports TO service_role;

REVOKE ALL ON TABLE public.dependency_scan_reports_id_seq FROM PUBLIC, anon, authenticated, service_role; GRANT SELECT, UPDATE, USAGE ON TABLE public.dependency_scan_reports_id_seq TO anon; GRANT SELECT, UPDATE, USAGE ON TABLE public.dependency_scan_reports_id_seq TO authenticated; GRANT SELECT, UPDATE, USAGE ON TABLE public.dependency_scan_reports_id_seq TO service_role;

REVOKE ALL ON TABLE public.digest_email_sends FROM PUBLIC, anon, authenticated, service_role; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.digest_email_sends TO service_role;

REVOKE ALL ON TABLE public.editor_quadrants FROM PUBLIC, anon, authenticated, service_role; GRANT MAINTAIN, SELECT ON TABLE public.editor_quadrants TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.editor_quadrants TO service_role;

REVOKE ALL ON TABLE public.email_server_settings FROM PUBLIC, anon, authenticated, service_role; GRANT MAINTAIN ON TABLE public.email_server_settings TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.email_server_settings TO service_role;

REVOKE ALL ON TABLE public.evaluation_reminder_email_sends FROM PUBLIC, anon, authenticated, service_role; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.evaluation_reminder_email_sends TO service_role;

REVOKE ALL ON TABLE public.evaluation_reminder_runs FROM PUBLIC, anon, authenticated, service_role; GRANT SELECT ON TABLE public.evaluation_reminder_runs TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.evaluation_reminder_runs TO service_role;

REVOKE ALL ON TABLE public.evaluation_reminder_settings FROM PUBLIC, anon, authenticated, service_role; GRANT SELECT ON TABLE public.evaluation_reminder_settings TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.evaluation_reminder_settings TO service_role;

REVOKE ALL ON TABLE public.external_references FROM PUBLIC, anon, authenticated, service_role; GRANT MAINTAIN ON TABLE public.external_references TO anon; GRANT DELETE, INSERT, MAINTAIN, SELECT, UPDATE ON TABLE public.external_references TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.external_references TO service_role;

REVOKE ALL ON TABLE public.feature_flag_events FROM PUBLIC, anon, authenticated, service_role; GRANT SELECT ON TABLE public.feature_flag_events TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.feature_flag_events TO service_role;

REVOKE ALL ON TABLE public.feature_flag_events_id_seq FROM PUBLIC, anon, authenticated, service_role; GRANT SELECT, UPDATE, USAGE ON TABLE public.feature_flag_events_id_seq TO anon; GRANT SELECT, UPDATE, USAGE ON TABLE public.feature_flag_events_id_seq TO authenticated; GRANT SELECT, UPDATE, USAGE ON TABLE public.feature_flag_events_id_seq TO service_role;

REVOKE ALL ON TABLE public.feature_flags FROM PUBLIC, anon, authenticated, service_role; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.feature_flags TO service_role;

REVOKE ALL ON TABLE public.feature_flags_public FROM PUBLIC, anon, authenticated, service_role; GRANT SELECT ON TABLE public.feature_flags_public TO anon; GRANT SELECT ON TABLE public.feature_flags_public TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.feature_flags_public TO service_role;

REVOKE ALL ON TABLE public.feature_registry FROM PUBLIC, anon, authenticated, service_role; GRANT SELECT ON TABLE public.feature_registry TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.feature_registry TO service_role;

REVOKE ALL ON TABLE public.feature_registry_defaults FROM PUBLIC, anon, authenticated, service_role; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.feature_registry_defaults TO service_role;

REVOKE ALL ON TABLE public.governance_policy FROM PUBLIC, anon, authenticated, service_role; GRANT MAINTAIN ON TABLE public.governance_policy TO anon; GRANT MAINTAIN, SELECT ON TABLE public.governance_policy TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.governance_policy TO service_role;

REVOKE ALL ON TABLE public.integration_connectors FROM PUBLIC, anon, authenticated, service_role; GRANT MAINTAIN ON TABLE public.integration_connectors TO anon; GRANT MAINTAIN, SELECT, UPDATE ON TABLE public.integration_connectors TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.integration_connectors TO service_role;

REVOKE ALL ON TABLE public.item_comments FROM PUBLIC, anon, authenticated, service_role; GRANT MAINTAIN, SELECT ON TABLE public.item_comments TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.item_comments TO service_role;

REVOKE ALL ON TABLE public.notification_outbox FROM PUBLIC, anon, authenticated, service_role; GRANT MAINTAIN ON TABLE public.notification_outbox TO anon; GRANT MAINTAIN, SELECT ON TABLE public.notification_outbox TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.notification_outbox TO service_role;

REVOKE ALL ON TABLE public.notification_outbox_id_seq FROM PUBLIC, anon, authenticated, service_role; GRANT SELECT, UPDATE, USAGE ON TABLE public.notification_outbox_id_seq TO anon; GRANT SELECT, UPDATE, USAGE ON TABLE public.notification_outbox_id_seq TO authenticated; GRANT SELECT, UPDATE, USAGE ON TABLE public.notification_outbox_id_seq TO service_role;

REVOKE ALL ON TABLE public.notification_preferences FROM PUBLIC, anon, authenticated, service_role; GRANT MAINTAIN ON TABLE public.notification_preferences TO anon; GRANT INSERT, MAINTAIN, SELECT, UPDATE ON TABLE public.notification_preferences TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.notification_preferences TO service_role;

REVOKE ALL ON TABLE public.notifications FROM PUBLIC, anon, authenticated, service_role; GRANT MAINTAIN ON TABLE public.notifications TO anon; GRANT MAINTAIN, SELECT ON TABLE public.notifications TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.notifications TO service_role;

REVOKE ALL ON TABLE public.notifications_id_seq FROM PUBLIC, anon, authenticated, service_role; GRANT SELECT, UPDATE, USAGE ON TABLE public.notifications_id_seq TO anon; GRANT SELECT, UPDATE, USAGE ON TABLE public.notifications_id_seq TO authenticated; GRANT SELECT, UPDATE, USAGE ON TABLE public.notifications_id_seq TO service_role;

REVOKE ALL ON TABLE public.ops_error_daily FROM PUBLIC, anon, authenticated, service_role; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.ops_error_daily TO service_role;

REVOKE ALL ON TABLE public.ops_error_groups FROM PUBLIC, anon, authenticated, service_role; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.ops_error_groups TO service_role;

REVOKE ALL ON TABLE public.ops_health_checks FROM PUBLIC, anon, authenticated, service_role; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.ops_health_checks TO service_role;

REVOKE ALL ON TABLE public.ops_health_checks_id_seq FROM PUBLIC, anon, authenticated, service_role; GRANT SELECT, UPDATE, USAGE ON TABLE public.ops_health_checks_id_seq TO anon; GRANT SELECT, UPDATE, USAGE ON TABLE public.ops_health_checks_id_seq TO authenticated; GRANT SELECT, UPDATE, USAGE ON TABLE public.ops_health_checks_id_seq TO service_role;

REVOKE ALL ON TABLE public.ops_incidents FROM PUBLIC, anon, authenticated, service_role; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.ops_incidents TO service_role;

REVOKE ALL ON TABLE public.ops_service_state FROM PUBLIC, anon, authenticated, service_role; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.ops_service_state TO service_role;

REVOKE ALL ON TABLE public.ops_services FROM PUBLIC, anon, authenticated, service_role; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.ops_services TO service_role;

REVOKE ALL ON TABLE public.perm_audit FROM PUBLIC, anon, authenticated, service_role; GRANT SELECT ON TABLE public.perm_audit TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.perm_audit TO service_role;

REVOKE ALL ON TABLE public.perm_audit_id_seq FROM PUBLIC, anon, authenticated, service_role; GRANT SELECT, UPDATE, USAGE ON TABLE public.perm_audit_id_seq TO service_role;

REVOKE ALL ON TABLE public.perm_group_members FROM PUBLIC, anon, authenticated, service_role; GRANT SELECT ON TABLE public.perm_group_members TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.perm_group_members TO service_role;

REVOKE ALL ON TABLE public.perm_group_quadrants FROM PUBLIC, anon, authenticated, service_role; GRANT SELECT ON TABLE public.perm_group_quadrants TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.perm_group_quadrants TO service_role;

REVOKE ALL ON TABLE public.perm_group_technologies FROM PUBLIC, anon, authenticated, service_role; GRANT SELECT ON TABLE public.perm_group_technologies TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.perm_group_technologies TO service_role;

REVOKE ALL ON TABLE public.perm_groups FROM PUBLIC, anon, authenticated, service_role; GRANT SELECT ON TABLE public.perm_groups TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.perm_groups TO service_role;

REVOKE ALL ON TABLE public.perm_service_grants FROM PUBLIC, anon, authenticated, service_role; GRANT SELECT ON TABLE public.perm_service_grants TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.perm_service_grants TO service_role;

REVOKE ALL ON TABLE public.perm_services FROM PUBLIC, anon, authenticated, service_role; GRANT SELECT ON TABLE public.perm_services TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.perm_services TO service_role;

REVOKE ALL ON TABLE public.perm_user_quadrants FROM PUBLIC, anon, authenticated, service_role; GRANT SELECT ON TABLE public.perm_user_quadrants TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.perm_user_quadrants TO service_role;

REVOKE ALL ON TABLE public.perm_user_technologies FROM PUBLIC, anon, authenticated, service_role; GRANT SELECT ON TABLE public.perm_user_technologies TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.perm_user_technologies TO service_role;

REVOKE ALL ON TABLE public.radar_analytics_salt FROM PUBLIC, anon, authenticated, service_role; GRANT MAINTAIN ON TABLE public.radar_analytics_salt TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.radar_analytics_salt TO service_role;

REVOKE ALL ON TABLE public.radar_change_events FROM PUBLIC, anon, authenticated, service_role; GRANT MAINTAIN ON TABLE public.radar_change_events TO anon; GRANT MAINTAIN, SELECT ON TABLE public.radar_change_events TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.radar_change_events TO service_role;

REVOKE ALL ON TABLE public.radar_change_events_id_seq FROM PUBLIC, anon, authenticated, service_role; GRANT SELECT, UPDATE, USAGE ON TABLE public.radar_change_events_id_seq TO anon; GRANT SELECT, UPDATE, USAGE ON TABLE public.radar_change_events_id_seq TO authenticated; GRANT SELECT, UPDATE, USAGE ON TABLE public.radar_change_events_id_seq TO service_role;

REVOKE ALL ON TABLE public.radar_config FROM PUBLIC, anon, authenticated, service_role; GRANT MAINTAIN ON TABLE public.radar_config TO anon; GRANT DELETE, INSERT, MAINTAIN, SELECT, UPDATE ON TABLE public.radar_config TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.radar_config TO service_role;

REVOKE ALL ON TABLE public.radar_current_publication FROM PUBLIC, anon, authenticated, service_role; GRANT MAINTAIN, SELECT ON TABLE public.radar_current_publication TO anon; GRANT MAINTAIN, SELECT ON TABLE public.radar_current_publication TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.radar_current_publication TO service_role;

REVOKE ALL ON TABLE public.radar_event_daily FROM PUBLIC, anon, authenticated, service_role; GRANT MAINTAIN ON TABLE public.radar_event_daily TO anon; GRANT MAINTAIN, SELECT ON TABLE public.radar_event_daily TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.radar_event_daily TO service_role;

REVOKE ALL ON TABLE public.radar_event_hourly FROM PUBLIC, anon, authenticated, service_role; GRANT MAINTAIN ON TABLE public.radar_event_hourly TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.radar_event_hourly TO service_role;

REVOKE ALL ON TABLE public.radar_event_limits FROM PUBLIC, anon, authenticated, service_role; GRANT MAINTAIN ON TABLE public.radar_event_limits TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.radar_event_limits TO service_role;

REVOKE ALL ON TABLE public.radar_event_visitors FROM PUBLIC, anon, authenticated, service_role; GRANT MAINTAIN ON TABLE public.radar_event_visitors TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.radar_event_visitors TO service_role;

REVOKE ALL ON TABLE public.radar_events FROM PUBLIC, anon, authenticated, service_role; GRANT MAINTAIN ON TABLE public.radar_events TO anon; GRANT MAINTAIN, SELECT ON TABLE public.radar_events TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.radar_events TO service_role;

REVOKE ALL ON TABLE public.radar_item_daily FROM PUBLIC, anon, authenticated, service_role; GRANT MAINTAIN ON TABLE public.radar_item_daily TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.radar_item_daily TO service_role;

REVOKE ALL ON TABLE public.radar_items FROM PUBLIC, anon, authenticated, service_role; GRANT MAINTAIN, SELECT ON TABLE public.radar_items TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.radar_items TO service_role;

REVOKE ALL ON TABLE public.radar_items_public FROM PUBLIC, anon, authenticated, service_role; GRANT MAINTAIN, SELECT ON TABLE public.radar_items_public TO anon; GRANT MAINTAIN, SELECT ON TABLE public.radar_items_public TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.radar_items_public TO service_role;

REVOKE ALL ON TABLE public.radar_publication_items FROM PUBLIC, anon, authenticated, service_role; GRANT MAINTAIN, SELECT ON TABLE public.radar_publication_items TO anon; GRANT MAINTAIN, SELECT ON TABLE public.radar_publication_items TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.radar_publication_items TO service_role;

REVOKE ALL ON TABLE public.radar_publications FROM PUBLIC, anon, authenticated, service_role; GRANT MAINTAIN, SELECT ON TABLE public.radar_publications TO anon; GRANT MAINTAIN, SELECT ON TABLE public.radar_publications TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.radar_publications TO service_role;

REVOKE ALL ON TABLE public.radar_publish_policy FROM PUBLIC, anon, authenticated, service_role; GRANT MAINTAIN, SELECT ON TABLE public.radar_publish_policy TO anon; GRANT MAINTAIN, SELECT ON TABLE public.radar_publish_policy TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.radar_publish_policy TO service_role;

REVOKE ALL ON TABLE public.radar_replace_ops FROM PUBLIC, anon, authenticated, service_role; GRANT MAINTAIN ON TABLE public.radar_replace_ops TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.radar_replace_ops TO service_role;

REVOKE ALL ON TABLE public.radar_search_miss_dismissals FROM PUBLIC, anon, authenticated, service_role; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.radar_search_miss_dismissals TO service_role;

REVOKE ALL ON TABLE public.radar_search_misses FROM PUBLIC, anon, authenticated, service_role; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.radar_search_misses TO service_role;

REVOKE ALL ON TABLE public.radar_snapshots FROM PUBLIC, anon, authenticated, service_role; GRANT MAINTAIN ON TABLE public.radar_snapshots TO anon; GRANT MAINTAIN, SELECT ON TABLE public.radar_snapshots TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.radar_snapshots TO service_role;

REVOKE ALL ON TABLE public.request_assignments FROM PUBLIC, anon, authenticated, service_role; GRANT MAINTAIN ON TABLE public.request_assignments TO anon; GRANT MAINTAIN, SELECT ON TABLE public.request_assignments TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.request_assignments TO service_role;

REVOKE ALL ON TABLE public.request_decisions FROM PUBLIC, anon, authenticated, service_role; GRANT MAINTAIN ON TABLE public.request_decisions TO anon; GRANT MAINTAIN, SELECT ON TABLE public.request_decisions TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.request_decisions TO service_role;

REVOKE ALL ON TABLE public.request_decisions_id_seq FROM PUBLIC, anon, authenticated, service_role; GRANT SELECT, UPDATE, USAGE ON TABLE public.request_decisions_id_seq TO anon; GRANT SELECT, UPDATE, USAGE ON TABLE public.request_decisions_id_seq TO authenticated; GRANT SELECT, UPDATE, USAGE ON TABLE public.request_decisions_id_seq TO service_role;

REVOKE ALL ON TABLE public.request_review_marks FROM PUBLIC, anon, authenticated, service_role; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.request_review_marks TO service_role;

REVOKE ALL ON TABLE public.request_tracking_settings FROM PUBLIC, anon, authenticated, service_role; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.request_tracking_settings TO service_role;

REVOKE ALL ON TABLE public.request_update_email_sends FROM PUBLIC, anon, authenticated, service_role; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.request_update_email_sends TO service_role;

REVOKE ALL ON TABLE public.review_cycle_policy FROM PUBLIC, anon, authenticated, service_role; GRANT MAINTAIN ON TABLE public.review_cycle_policy TO anon; GRANT MAINTAIN, SELECT ON TABLE public.review_cycle_policy TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.review_cycle_policy TO service_role;

REVOKE ALL ON TABLE public.review_cycle_policy_id_seq FROM PUBLIC, anon, authenticated, service_role; GRANT SELECT, UPDATE, USAGE ON TABLE public.review_cycle_policy_id_seq TO anon; GRANT SELECT, UPDATE, USAGE ON TABLE public.review_cycle_policy_id_seq TO authenticated; GRANT SELECT, UPDATE, USAGE ON TABLE public.review_cycle_policy_id_seq TO service_role;

REVOKE ALL ON TABLE public.review_events FROM PUBLIC, anon, authenticated, service_role; GRANT MAINTAIN ON TABLE public.review_events TO anon; GRANT MAINTAIN, SELECT ON TABLE public.review_events TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.review_events TO service_role;

REVOKE ALL ON TABLE public.review_events_id_seq FROM PUBLIC, anon, authenticated, service_role; GRANT SELECT, UPDATE, USAGE ON TABLE public.review_events_id_seq TO anon; GRANT SELECT, UPDATE, USAGE ON TABLE public.review_events_id_seq TO authenticated; GRANT SELECT, UPDATE, USAGE ON TABLE public.review_events_id_seq TO service_role;

REVOKE ALL ON TABLE public.saved_views FROM PUBLIC, anon, authenticated, service_role; GRANT MAINTAIN ON TABLE public.saved_views TO anon; GRANT DELETE, INSERT, MAINTAIN, SELECT, UPDATE ON TABLE public.saved_views TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.saved_views TO service_role;

REVOKE ALL ON TABLE public.security_events FROM PUBLIC, anon, authenticated, service_role; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.security_events TO service_role;

REVOKE ALL ON TABLE public.security_events_archive FROM PUBLIC, anon, authenticated, service_role; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.security_events_archive TO service_role;

REVOKE ALL ON TABLE public.security_setting_reviews FROM PUBLIC, anon, authenticated, service_role; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.security_setting_reviews TO service_role;

REVOKE ALL ON TABLE public.security_viewers FROM PUBLIC, anon, authenticated, service_role; GRANT SELECT ON TABLE public.security_viewers TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.security_viewers TO service_role;

REVOKE ALL ON TABLE public.team_usage FROM PUBLIC, anon, authenticated, service_role; GRANT MAINTAIN, SELECT ON TABLE public.team_usage TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.team_usage TO service_role;

REVOKE ALL ON TABLE public.team_usage_events FROM PUBLIC, anon, authenticated, service_role; GRANT MAINTAIN, SELECT ON TABLE public.team_usage_events TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.team_usage_events TO service_role;

REVOKE ALL ON TABLE public.team_usage_events_id_seq FROM PUBLIC, anon, authenticated, service_role; GRANT SELECT, UPDATE, USAGE ON TABLE public.team_usage_events_id_seq TO anon; GRANT SELECT, UPDATE, USAGE ON TABLE public.team_usage_events_id_seq TO authenticated; GRANT SELECT, UPDATE, USAGE ON TABLE public.team_usage_events_id_seq TO service_role;

REVOKE ALL ON TABLE public.team_webhook_queue FROM PUBLIC, anon, authenticated, service_role; GRANT MAINTAIN ON TABLE public.team_webhook_queue TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.team_webhook_queue TO service_role;

REVOKE ALL ON TABLE public.team_webhook_queue_id_seq FROM PUBLIC, anon, authenticated, service_role; GRANT SELECT, UPDATE, USAGE ON TABLE public.team_webhook_queue_id_seq TO anon; GRANT SELECT, UPDATE, USAGE ON TABLE public.team_webhook_queue_id_seq TO authenticated; GRANT SELECT, UPDATE, USAGE ON TABLE public.team_webhook_queue_id_seq TO service_role;

REVOKE ALL ON TABLE public.team_webhooks FROM PUBLIC, anon, authenticated, service_role; GRANT MAINTAIN ON TABLE public.team_webhooks TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.team_webhooks TO service_role;

REVOKE ALL ON TABLE public.teams FROM PUBLIC, anon, authenticated, service_role; GRANT MAINTAIN ON TABLE public.teams TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.teams TO service_role;

REVOKE ALL ON TABLE public.tech_assessment_events FROM PUBLIC, anon, authenticated, service_role; GRANT MAINTAIN ON TABLE public.tech_assessment_events TO anon; GRANT MAINTAIN, SELECT ON TABLE public.tech_assessment_events TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.tech_assessment_events TO service_role;

REVOKE ALL ON TABLE public.tech_assessment_events_id_seq FROM PUBLIC, anon, authenticated, service_role; GRANT SELECT, UPDATE, USAGE ON TABLE public.tech_assessment_events_id_seq TO anon; GRANT SELECT, UPDATE, USAGE ON TABLE public.tech_assessment_events_id_seq TO authenticated; GRANT SELECT, UPDATE, USAGE ON TABLE public.tech_assessment_events_id_seq TO service_role;

REVOKE ALL ON TABLE public.tech_assessment_scores FROM PUBLIC, anon, authenticated, service_role; GRANT MAINTAIN ON TABLE public.tech_assessment_scores TO anon; GRANT MAINTAIN, SELECT ON TABLE public.tech_assessment_scores TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.tech_assessment_scores TO service_role;

REVOKE ALL ON TABLE public.tech_assessments FROM PUBLIC, anon, authenticated, service_role; GRANT MAINTAIN ON TABLE public.tech_assessments TO anon; GRANT MAINTAIN, SELECT ON TABLE public.tech_assessments TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.tech_assessments TO service_role;

REVOKE ALL ON TABLE public.tech_feedback FROM PUBLIC, anon, authenticated, service_role; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.tech_feedback TO service_role;

REVOKE ALL ON TABLE public.tech_feedback_salt FROM PUBLIC, anon, authenticated, service_role; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.tech_feedback_salt TO service_role;

REVOKE ALL ON TABLE public.tech_feedback_settings FROM PUBLIC, anon, authenticated, service_role; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.tech_feedback_settings TO service_role;

REVOKE ALL ON TABLE public.tech_feedback_summary_runs FROM PUBLIC, anon, authenticated, service_role; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.tech_feedback_summary_runs TO service_role;

REVOKE ALL ON TABLE public.technology_access_state FROM PUBLIC, anon, authenticated, service_role; GRANT SELECT ON TABLE public.technology_access_state TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.technology_access_state TO service_role;

REVOKE ALL ON TABLE public.technology_cybersecurity_grants FROM PUBLIC, anon, authenticated, service_role; GRANT SELECT ON TABLE public.technology_cybersecurity_grants TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.technology_cybersecurity_grants TO service_role;

REVOKE ALL ON TABLE public.technology_requests FROM PUBLIC, anon, authenticated, service_role; GRANT MAINTAIN, SELECT ON TABLE public.technology_requests TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.technology_requests TO service_role;

REVOKE ALL ON TABLE public.technology_review_receipts FROM PUBLIC, anon, authenticated, service_role; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.technology_review_receipts TO service_role;

REVOKE ALL ON TABLE public.technology_review_receipts_id_seq FROM PUBLIC, anon, authenticated, service_role; GRANT SELECT, UPDATE, USAGE ON TABLE public.technology_review_receipts_id_seq TO service_role;

REVOKE ALL ON TABLE public.technology_stewardship FROM PUBLIC, anon, authenticated, service_role; GRANT MAINTAIN ON TABLE public.technology_stewardship TO anon; GRANT MAINTAIN, SELECT ON TABLE public.technology_stewardship TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.technology_stewardship TO service_role;

REVOKE ALL ON TABLE public.user_follows FROM PUBLIC, anon, authenticated, service_role; GRANT INSERT, MAINTAIN, SELECT, UPDATE ON TABLE public.user_follows TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.user_follows TO service_role;

REVOKE ALL ON TABLE public.user_roles FROM PUBLIC, anon, authenticated, service_role; GRANT MAINTAIN, SELECT ON TABLE public.user_roles TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.user_roles TO service_role;

REVOKE ALL ON TABLE public.webhook_channels FROM PUBLIC, anon, authenticated, service_role; GRANT MAINTAIN ON TABLE public.webhook_channels TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.webhook_channels TO service_role;

REVOKE ALL ON TABLE public.webhook_deliveries FROM PUBLIC, anon, authenticated, service_role; GRANT MAINTAIN ON TABLE public.webhook_deliveries TO authenticated; GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.webhook_deliveries TO service_role;

GRANT SELECT (audience) ON TABLE public.feature_flags TO anon; GRANT SELECT (audience) ON TABLE public.feature_flags TO authenticated;

GRANT SELECT (enabled) ON TABLE public.feature_flags TO anon; GRANT SELECT (enabled) ON TABLE public.feature_flags TO authenticated;

GRANT SELECT (key) ON TABLE public.feature_flags TO anon; GRANT SELECT (key) ON TABLE public.feature_flags TO authenticated;

GRANT SELECT (created_at) ON TABLE public.teams TO authenticated;

GRANT SELECT (id) ON TABLE public.teams TO authenticated;

GRANT SELECT (name) ON TABLE public.teams TO authenticated;

REVOKE ALL ON FUNCTION public.active_admin_ids() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.active_admin_ids() TO service_role;

REVOKE ALL ON FUNCTION public.admin_activity_immutable() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.admin_activity_immutable() TO authenticated; GRANT EXECUTE ON FUNCTION public.admin_activity_immutable() TO service_role;

REVOKE ALL ON FUNCTION public.admin_activity_no_truncate() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.admin_activity_no_truncate() TO authenticated; GRANT EXECUTE ON FUNCTION public.admin_activity_no_truncate() TO service_role;

REVOKE ALL ON FUNCTION public.admin_auth_events(integer) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.admin_auth_events(integer) TO authenticated; GRANT EXECUTE ON FUNCTION public.admin_auth_events(integer) TO service_role;

REVOKE ALL ON FUNCTION public.admin_change_queue(text,integer) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.admin_change_queue(text,integer) TO authenticated; GRANT EXECUTE ON FUNCTION public.admin_change_queue(text,integer) TO service_role;

REVOKE ALL ON FUNCTION public.admin_change_review(uuid,text,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.admin_change_review(uuid,text,text) TO authenticated; GRANT EXECUTE ON FUNCTION public.admin_change_review(uuid,text,text) TO service_role;

REVOKE ALL ON FUNCTION public.admin_list_users(text,text,integer,integer) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.admin_list_users(text,text,integer,integer) TO authenticated; GRANT EXECUTE ON FUNCTION public.admin_list_users(text,text,integer,integer) TO service_role;

REVOKE ALL ON FUNCTION public.ai_begin(uuid,text,text,integer) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.ai_begin(uuid,text,text,integer) TO service_role;

REVOKE ALL ON FUNCTION public.ai_begin(uuid,text,text,integer,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.ai_begin(uuid,text,text,integer,text) TO service_role;

REVOKE ALL ON FUNCTION public.ai_begin_attributed(uuid,text,text,integer,text,text,boolean) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.ai_begin_attributed(uuid,text,text,integer,text,text,boolean) TO service_role;

REVOKE ALL ON FUNCTION public.ai_begin_budget_core(uuid,text,text,integer) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.ai_begin_budget_core(uuid,text,text,integer) TO service_role;

REVOKE ALL ON FUNCTION public.ai_begin_budget_core(uuid,text,text,integer,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.ai_begin_budget_core(uuid,text,text,integer,text) TO service_role;

REVOKE ALL ON FUNCTION public.ai_begin_scheduled(text,integer) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.ai_begin_scheduled(text,integer) TO service_role;

REVOKE ALL ON FUNCTION public.ai_begin_scheduled(text,integer,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.ai_begin_scheduled(text,integer,text) TO service_role;

REVOKE ALL ON FUNCTION public.ai_begin_scheduled_before_trends(text,integer,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.ai_begin_scheduled_before_trends(text,integer,text) TO service_role;

REVOKE ALL ON FUNCTION public.ai_committed_spend(uuid) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.ai_committed_spend(uuid) TO service_role;

REVOKE ALL ON FUNCTION public.ai_cost_report(timestamp with time zone,timestamp with time zone,text,text,uuid,text,text,integer,integer) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.ai_cost_report(timestamp with time zone,timestamp with time zone,text,text,uuid,text,text,integer,integer) TO service_role; GRANT EXECUTE ON FUNCTION public.ai_cost_report(timestamp with time zone,timestamp with time zone,text,text,uuid,text,text,integer,integer) TO authenticated;

REVOKE ALL ON FUNCTION public.ai_cost_require() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.ai_cost_require() TO service_role;

REVOKE ALL ON FUNCTION public.ai_cost_thresholds_set(integer[]) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.ai_cost_thresholds_set(integer[]) TO service_role; GRANT EXECUTE ON FUNCTION public.ai_cost_thresholds_set(integer[]) TO authenticated;

REVOKE ALL ON FUNCTION public.ai_finish(uuid,text,integer,integer,integer,integer,numeric,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.ai_finish(uuid,text,integer,integer,integer,integer,numeric,text) TO service_role;

REVOKE ALL ON FUNCTION public.ai_finish(uuid,text,integer,integer,integer,integer,numeric,text,boolean) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.ai_finish(uuid,text,integer,integer,integer,integer,numeric,text,boolean) TO service_role;

REVOKE ALL ON FUNCTION public.ai_finish_observed(uuid,text,integer,integer,integer,integer,numeric,text,boolean,text[],integer) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.ai_finish_observed(uuid,text,integer,integer,integer,integer,numeric,text,boolean,text[],integer) TO service_role;

REVOKE ALL ON FUNCTION public.ai_hold_cost(integer,integer,integer,numeric,numeric) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.ai_hold_cost(integer,integer,integer,numeric,numeric) TO service_role;

REVOKE ALL ON FUNCTION public.ai_hold_raise(uuid,integer,integer) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.ai_hold_raise(uuid,integer,integer) TO service_role;

REVOKE ALL ON FUNCTION public.ai_price_save(text,numeric,numeric,timestamp with time zone,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.ai_price_save(text,numeric,numeric,timestamp with time zone,text) TO service_role; GRANT EXECUTE ON FUNCTION public.ai_price_save(text,numeric,numeric,timestamp with time zone,text) TO authenticated;

REVOKE ALL ON FUNCTION public.ai_price_version_locked() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.ai_price_version_locked() TO service_role;

REVOKE ALL ON FUNCTION public.ai_prices_list() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.ai_prices_list() TO service_role; GRANT EXECUTE ON FUNCTION public.ai_prices_list() TO authenticated;

REVOKE ALL ON FUNCTION public.ai_release_block(uuid) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.ai_release_block(uuid) TO authenticated; GRANT EXECUTE ON FUNCTION public.ai_release_block(uuid) TO service_role;

REVOKE ALL ON FUNCTION public.ai_save_budget(jsonb) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.ai_save_budget(jsonb) TO authenticated; GRANT EXECUTE ON FUNCTION public.ai_save_budget(jsonb) TO service_role;

REVOKE ALL ON FUNCTION public.ai_security_record(uuid,text,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.ai_security_record(uuid,text,text) TO service_role;

REVOKE ALL ON FUNCTION public.ai_suggestion_accept_item(uuid,text,text,text,jsonb) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.ai_suggestion_accept_item(uuid,text,text,text,jsonb) TO service_role; GRANT EXECUTE ON FUNCTION public.ai_suggestion_accept_item(uuid,text,text,text,jsonb) TO authenticated;

REVOKE ALL ON FUNCTION public.ai_suggestion_review(uuid,text,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.ai_suggestion_review(uuid,text,text) TO authenticated; GRANT EXECUTE ON FUNCTION public.ai_suggestion_review(uuid,text,text) TO service_role;

REVOKE ALL ON FUNCTION public.ai_suggestion_review_item(uuid,text,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.ai_suggestion_review_item(uuid,text,text) TO authenticated; GRANT EXECUTE ON FUNCTION public.ai_suggestion_review_item(uuid,text,text) TO service_role;

REVOKE ALL ON FUNCTION public.ai_trends_claim(text,boolean,date) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.ai_trends_claim(text,boolean,date) TO service_role;

REVOKE ALL ON FUNCTION public.ai_trends_finish(uuid,jsonb,text,text,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.ai_trends_finish(uuid,jsonb,text,text,text) TO service_role;

REVOKE ALL ON FUNCTION public.ai_trends_read() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.ai_trends_read() TO service_role; GRANT EXECUTE ON FUNCTION public.ai_trends_read() TO authenticated;

REVOKE ALL ON FUNCTION public.ai_unpriced_models(text[]) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.ai_unpriced_models(text[]) TO service_role; GRANT EXECUTE ON FUNCTION public.ai_unpriced_models(text[]) TO authenticated;

REVOKE ALL ON FUNCTION public.ai_usage_policy() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.ai_usage_policy() TO authenticated; GRANT EXECUTE ON FUNCTION public.ai_usage_policy() TO service_role; GRANT EXECUTE ON FUNCTION public.ai_usage_policy() TO anon;

REVOKE ALL ON FUNCTION public.ai_usage_summary() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.ai_usage_summary() TO authenticated; GRANT EXECUTE ON FUNCTION public.ai_usage_summary() TO service_role;

REVOKE ALL ON FUNCTION public.api_key_create(text,text[],timestamp with time zone,text,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.api_key_create(text,text[],timestamp with time zone,text,text) TO authenticated; GRANT EXECUTE ON FUNCTION public.api_key_create(text,text[],timestamp with time zone,text,text) TO service_role;

REVOKE ALL ON FUNCTION public.api_key_revoke(uuid) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.api_key_revoke(uuid) TO authenticated; GRANT EXECUTE ON FUNCTION public.api_key_revoke(uuid) TO service_role;

REVOKE ALL ON FUNCTION public.api_key_verify(text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.api_key_verify(text) TO service_role;

REVOKE ALL ON FUNCTION public.api_keys_list() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.api_keys_list() TO authenticated; GRANT EXECUTE ON FUNCTION public.api_keys_list() TO service_role;

REVOKE ALL ON FUNCTION public.api_rate_hit(text,text,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.api_rate_hit(text,text,text) TO service_role;

REVOKE ALL ON FUNCTION public.api_rate_hit_window(text,text,integer,integer) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.api_rate_hit_window(text,text,integer,integer) TO service_role;

REVOKE ALL ON FUNCTION public.api_rate_top() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.api_rate_top() TO authenticated; GRANT EXECUTE ON FUNCTION public.api_rate_top() TO service_role;

REVOKE ALL ON FUNCTION public.assert_admin_removable(uuid) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.assert_admin_removable(uuid) TO authenticated; GRANT EXECUTE ON FUNCTION public.assert_admin_removable(uuid) TO service_role;

REVOKE ALL ON FUNCTION public.assessment_compute_score(uuid) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.assessment_compute_score(uuid) TO authenticated; GRANT EXECUTE ON FUNCTION public.assessment_compute_score(uuid) TO service_role;

REVOKE ALL ON FUNCTION public.assessment_criteria_save(jsonb) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.assessment_criteria_save(jsonb) TO authenticated; GRANT EXECUTE ON FUNCTION public.assessment_criteria_save(jsonb) TO service_role;

REVOKE ALL ON FUNCTION public.assessment_events_immutable() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.assessment_events_immutable() TO authenticated; GRANT EXECUTE ON FUNCTION public.assessment_events_immutable() TO service_role;

REVOKE ALL ON FUNCTION public.assessment_set_status(uuid,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.assessment_set_status(uuid,text) TO authenticated; GRANT EXECUTE ON FUNCTION public.assessment_set_status(uuid,text) TO service_role;

REVOKE ALL ON FUNCTION public.assessment_upsert(text,text,jsonb,date,jsonb,uuid) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.assessment_upsert(text,text,jsonb,date,jsonb,uuid) TO authenticated; GRANT EXECUTE ON FUNCTION public.assessment_upsert(text,text,jsonb,date,jsonb,uuid) TO service_role;

REVOKE ALL ON FUNCTION public.audit_log_export(integer) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.audit_log_export(integer) TO authenticated; GRANT EXECUTE ON FUNCTION public.audit_log_export(integer) TO service_role;

REVOKE ALL ON FUNCTION public.audit_prune() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.audit_prune() TO service_role;

REVOKE ALL ON FUNCTION public.audit_record(uuid,text,text,text,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.audit_record(uuid,text,text,text,text) TO service_role;

REVOKE ALL ON FUNCTION public.bootstrap_admin(uuid,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.bootstrap_admin(uuid,text) TO service_role;

REVOKE ALL ON FUNCTION public.can_access_request(uuid,uuid) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.can_access_request(uuid,uuid) TO authenticated; GRANT EXECUTE ON FUNCTION public.can_access_request(uuid,uuid) TO service_role;

REVOKE ALL ON FUNCTION public.can_access_request_path(uuid,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.can_access_request_path(uuid,text) TO authenticated; GRANT EXECUTE ON FUNCTION public.can_access_request_path(uuid,text) TO service_role;

REVOKE ALL ON FUNCTION public.can_edit_items(uuid) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.can_edit_items(uuid) TO authenticated; GRANT EXECUTE ON FUNCTION public.can_edit_items(uuid) TO service_role;

REVOKE ALL ON FUNCTION public.can_edit_quadrant(uuid,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.can_edit_quadrant(uuid,text) TO authenticated; GRANT EXECUTE ON FUNCTION public.can_edit_quadrant(uuid,text) TO service_role;

REVOKE ALL ON FUNCTION public.comment_authors(uuid[]) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.comment_authors(uuid[]) TO service_role; GRANT EXECUTE ON FUNCTION public.comment_authors(uuid[]) TO authenticated;

REVOKE ALL ON FUNCTION public.committee_access() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_access() TO service_role; GRANT EXECUTE ON FUNCTION public.committee_access() TO authenticated;

REVOKE ALL ON FUNCTION public.committee_action_remove(uuid) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_action_remove(uuid) TO service_role; GRANT EXECUTE ON FUNCTION public.committee_action_remove(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.committee_action_save(uuid,uuid,text,uuid,text,date,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_action_save(uuid,uuid,text,uuid,text,date,text) TO service_role; GRANT EXECUTE ON FUNCTION public.committee_action_save(uuid,uuid,text,uuid,text,date,text) TO authenticated;

REVOKE ALL ON FUNCTION public.committee_action_set_status(uuid,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_action_set_status(uuid,text) TO service_role; GRANT EXECUTE ON FUNCTION public.committee_action_set_status(uuid,text) TO authenticated;

REVOKE ALL ON FUNCTION public.committee_action_upsert(uuid,uuid,uuid,text,uuid,text,date,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_action_upsert(uuid,uuid,uuid,text,uuid,text,date,text) TO service_role; GRANT EXECUTE ON FUNCTION public.committee_action_upsert(uuid,uuid,uuid,text,uuid,text,date,text) TO authenticated;

REVOKE ALL ON FUNCTION public.committee_agenda_add(uuid,text,text,integer,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_agenda_add(uuid,text,text,integer,text) TO service_role; GRANT EXECUTE ON FUNCTION public.committee_agenda_add(uuid,text,text,integer,text) TO authenticated;

REVOKE ALL ON FUNCTION public.committee_agenda_remove(uuid) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_agenda_remove(uuid) TO service_role; GRANT EXECUTE ON FUNCTION public.committee_agenda_remove(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.committee_agenda_reorder(uuid,uuid[]) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_agenda_reorder(uuid,uuid[]) TO service_role; GRANT EXECUTE ON FUNCTION public.committee_agenda_reorder(uuid,uuid[]) TO authenticated;

REVOKE ALL ON FUNCTION public.committee_agenda_sources() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_agenda_sources() TO service_role; GRANT EXECUTE ON FUNCTION public.committee_agenda_sources() TO authenticated;

REVOKE ALL ON FUNCTION public.committee_apply_decision(uuid,integer) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_apply_decision(uuid,integer) TO service_role; GRANT EXECUTE ON FUNCTION public.committee_apply_decision(uuid,integer) TO authenticated;

REVOKE ALL ON FUNCTION public.committee_assert_ready() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_assert_ready() TO service_role;

REVOKE ALL ON FUNCTION public.committee_attendance_mark(uuid,uuid,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_attendance_mark(uuid,uuid,text) TO service_role; GRANT EXECUTE ON FUNCTION public.committee_attendance_mark(uuid,uuid,text) TO authenticated;

REVOKE ALL ON FUNCTION public.committee_attendance_set(uuid,uuid,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_attendance_set(uuid,uuid,text) TO service_role; GRANT EXECUTE ON FUNCTION public.committee_attendance_set(uuid,uuid,text) TO authenticated;

REVOKE ALL ON FUNCTION public.committee_audit(text,text,text,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_audit(text,text,text,text) TO service_role;

REVOKE ALL ON FUNCTION public.committee_circulation_cancel(uuid) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_circulation_cancel(uuid) TO service_role; GRANT EXECUTE ON FUNCTION public.committee_circulation_cancel(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.committee_circulation_open(uuid,integer) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_circulation_open(uuid,integer) TO service_role; GRANT EXECUTE ON FUNCTION public.committee_circulation_open(uuid,integer) TO authenticated;

REVOKE ALL ON FUNCTION public.committee_circulation_state(uuid) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_circulation_state(uuid) TO service_role; GRANT EXECUTE ON FUNCTION public.committee_circulation_state(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.committee_comment_add(uuid,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_comment_add(uuid,text) TO service_role; GRANT EXECUTE ON FUNCTION public.committee_comment_add(uuid,text) TO authenticated;

REVOKE ALL ON FUNCTION public.committee_decision_save(uuid,text,text,text,text,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_decision_save(uuid,text,text,text,text,text) TO service_role; GRANT EXECUTE ON FUNCTION public.committee_decision_save(uuid,text,text,text,text,text) TO authenticated;

REVOKE ALL ON FUNCTION public.committee_email_deliverable(text,boolean) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_email_deliverable(text,boolean) TO service_role;

REVOKE ALL ON FUNCTION public.committee_finalized_guard() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_finalized_guard() TO service_role;

REVOKE ALL ON FUNCTION public.committee_is_manager(uuid) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_is_manager(uuid) TO service_role;

REVOKE ALL ON FUNCTION public.committee_item_child_guard() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_item_child_guard() TO service_role;

REVOKE ALL ON FUNCTION public.committee_item_decide(uuid,text,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_item_decide(uuid,text,text) TO service_role; GRANT EXECUTE ON FUNCTION public.committee_item_decide(uuid,text,text) TO authenticated;

REVOKE ALL ON FUNCTION public.committee_item_links_set(uuid,jsonb) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_item_links_set(uuid,jsonb) TO service_role; GRANT EXECUTE ON FUNCTION public.committee_item_links_set(uuid,jsonb) TO authenticated;

REVOKE ALL ON FUNCTION public.committee_item_propose(uuid,text,text,text,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_item_propose(uuid,text,text,text,text) TO service_role; GRANT EXECUTE ON FUNCTION public.committee_item_propose(uuid,text,text,text,text) TO authenticated;

REVOKE ALL ON FUNCTION public.committee_item_record_decision(uuid,text,text,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_item_record_decision(uuid,text,text,text) TO service_role; GRANT EXECUTE ON FUNCTION public.committee_item_record_decision(uuid,text,text,text) TO authenticated;

REVOKE ALL ON FUNCTION public.committee_item_recusals(uuid[]) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_item_recusals(uuid[]) TO service_role; GRANT EXECUTE ON FUNCTION public.committee_item_recusals(uuid[]) TO authenticated;

REVOKE ALL ON FUNCTION public.committee_latest_decision(text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_latest_decision(text) TO service_role; GRANT EXECUTE ON FUNCTION public.committee_latest_decision(text) TO authenticated;

REVOKE ALL ON FUNCTION public.committee_manager_set(uuid,boolean) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_manager_set(uuid,boolean) TO service_role; GRANT EXECUTE ON FUNCTION public.committee_manager_set(uuid,boolean) TO authenticated;

REVOKE ALL ON FUNCTION public.committee_managers_list() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_managers_list() TO service_role; GRANT EXECUTE ON FUNCTION public.committee_managers_list() TO authenticated;

REVOKE ALL ON FUNCTION public.committee_meeting_advance(uuid,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_meeting_advance(uuid,text) TO service_role; GRANT EXECUTE ON FUNCTION public.committee_meeting_advance(uuid,text) TO authenticated;

REVOKE ALL ON FUNCTION public.committee_meeting_create(text,timestamp with time zone,text,text,uuid[]) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_meeting_create(text,timestamp with time zone,text,text,uuid[]) TO service_role; GRANT EXECUTE ON FUNCTION public.committee_meeting_create(text,timestamp with time zone,text,text,uuid[]) TO authenticated;

REVOKE ALL ON FUNCTION public.committee_meeting_delete(uuid) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_meeting_delete(uuid) TO service_role; GRANT EXECUTE ON FUNCTION public.committee_meeting_delete(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.committee_meeting_pack(uuid) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_meeting_pack(uuid) TO service_role; GRANT EXECUTE ON FUNCTION public.committee_meeting_pack(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.committee_meeting_prefs_save(integer,integer) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_meeting_prefs_save(integer,integer) TO service_role; GRANT EXECUTE ON FUNCTION public.committee_meeting_prefs_save(integer,integer) TO authenticated;

REVOKE ALL ON FUNCTION public.committee_meeting_save(uuid,text,timestamp with time zone,text,text,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_meeting_save(uuid,text,timestamp with time zone,text,text,text) TO service_role; GRANT EXECUTE ON FUNCTION public.committee_meeting_save(uuid,text,timestamp with time zone,text,text,text) TO authenticated;

REVOKE ALL ON FUNCTION public.committee_meeting_set_status(uuid,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_meeting_set_status(uuid,text) TO service_role; GRANT EXECUTE ON FUNCTION public.committee_meeting_set_status(uuid,text) TO authenticated;

REVOKE ALL ON FUNCTION public.committee_member_is_requester(uuid,uuid) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_member_is_requester(uuid,uuid) TO service_role;

REVOKE ALL ON FUNCTION public.committee_member_link(uuid,uuid) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_member_link(uuid,uuid) TO service_role; GRANT EXECUTE ON FUNCTION public.committee_member_link(uuid,uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.committee_member_recused(uuid,uuid) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_member_recused(uuid,uuid) TO service_role;

REVOKE ALL ON FUNCTION public.committee_member_save(uuid,text,text,text,boolean) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_member_save(uuid,text,text,text,boolean) TO service_role; GRANT EXECUTE ON FUNCTION public.committee_member_save(uuid,text,text,text,boolean) TO authenticated;

REVOKE ALL ON FUNCTION public.committee_member_upsert(uuid,text,text,text,boolean,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_member_upsert(uuid,text,text,text,boolean,text) TO service_role; GRANT EXECUTE ON FUNCTION public.committee_member_upsert(uuid,text,text,text,boolean,text) TO authenticated;

REVOKE ALL ON FUNCTION public.committee_minutes_save(uuid,text,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_minutes_save(uuid,text,text) TO service_role; GRANT EXECUTE ON FUNCTION public.committee_minutes_save(uuid,text,text) TO authenticated;

REVOKE ALL ON FUNCTION public.committee_mom_send_begin(uuid) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_mom_send_begin(uuid) TO service_role; GRANT EXECUTE ON FUNCTION public.committee_mom_send_begin(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.committee_mom_send_finish(uuid,integer,boolean,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_mom_send_finish(uuid,integer,boolean,text) TO service_role; GRANT EXECUTE ON FUNCTION public.committee_mom_send_finish(uuid,integer,boolean,text) TO authenticated;

REVOKE ALL ON FUNCTION public.committee_my_ballot() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_my_ballot() TO service_role; GRANT EXECUTE ON FUNCTION public.committee_my_ballot() TO authenticated;

REVOKE ALL ON FUNCTION public.committee_my_member() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_my_member() TO service_role;

REVOKE ALL ON FUNCTION public.committee_notify(uuid[],text,text,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_notify(uuid[],text,text,text) TO service_role;

REVOKE ALL ON FUNCTION public.committee_pack_email_claim(timestamp with time zone) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_pack_email_claim(timestamp with time zone) TO service_role;

REVOKE ALL ON FUNCTION public.committee_present_voters(uuid) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_present_voters(uuid) TO service_role;

REVOKE ALL ON FUNCTION public.committee_public_decision(text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_public_decision(text) TO service_role; GRANT EXECUTE ON FUNCTION public.committee_public_decision(text) TO authenticated;

REVOKE ALL ON FUNCTION public.committee_quorum_required(integer) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_quorum_required(integer) TO service_role;

REVOKE ALL ON FUNCTION public.committee_quorum_state(uuid,uuid) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_quorum_state(uuid,uuid) TO service_role;

REVOKE ALL ON FUNCTION public.committee_recusal_can_manage(uuid) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_recusal_can_manage(uuid) TO service_role;

REVOKE ALL ON FUNCTION public.committee_recusal_declare(uuid,uuid,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_recusal_declare(uuid,uuid,text) TO service_role; GRANT EXECUTE ON FUNCTION public.committee_recusal_declare(uuid,uuid,text) TO authenticated;

REVOKE ALL ON FUNCTION public.committee_recusal_withdraw(uuid,uuid) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_recusal_withdraw(uuid,uuid) TO service_role; GRANT EXECUTE ON FUNCTION public.committee_recusal_withdraw(uuid,uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.committee_reminder_run(timestamp with time zone) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_reminder_run(timestamp with time zone) TO service_role;

REVOKE ALL ON FUNCTION public.committee_require() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_require() TO service_role;

REVOKE ALL ON FUNCTION public.committee_rules_get() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_rules_get() TO service_role; GRANT EXECUTE ON FUNCTION public.committee_rules_get() TO authenticated;

REVOKE ALL ON FUNCTION public.committee_rules_save(text,text,integer,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_rules_save(text,text,integer,text) TO service_role; GRANT EXECUTE ON FUNCTION public.committee_rules_save(text,text,integer,text) TO authenticated;

REVOKE ALL ON FUNCTION public.committee_sample_members_remove() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_sample_members_remove() TO service_role; GRANT EXECUTE ON FUNCTION public.committee_sample_members_remove() TO authenticated;

REVOKE ALL ON FUNCTION public.committee_settings_save(text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_settings_save(text) TO service_role; GRANT EXECUTE ON FUNCTION public.committee_settings_save(text) TO authenticated;

REVOKE ALL ON FUNCTION public.committee_settings_update(text,integer) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_settings_update(text,integer) TO service_role; GRANT EXECUTE ON FUNCTION public.committee_settings_update(text,integer) TO authenticated;

REVOKE ALL ON FUNCTION public.committee_valid_quadrant(text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_valid_quadrant(text) TO service_role;

REVOKE ALL ON FUNCTION public.committee_vote_cast_self(uuid,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_vote_cast_self(uuid,text) TO service_role; GRANT EXECUTE ON FUNCTION public.committee_vote_cast_self(uuid,text) TO authenticated;

REVOKE ALL ON FUNCTION public.committee_vote_result(uuid) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_vote_result(uuid) TO service_role;

REVOKE ALL ON FUNCTION public.committee_vote_set(uuid,uuid,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_vote_set(uuid,uuid,text) TO service_role; GRANT EXECUTE ON FUNCTION public.committee_vote_set(uuid,uuid,text) TO authenticated;

REVOKE ALL ON FUNCTION public.committee_voting_count(uuid) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.committee_voting_count(uuid) TO service_role;

REVOKE ALL ON FUNCTION public.credential_request_decide(uuid,uuid,boolean) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.credential_request_decide(uuid,uuid,boolean) TO service_role;

REVOKE ALL ON FUNCTION public.demo_snapshot_build() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.demo_snapshot_build() TO authenticated; GRANT EXECUTE ON FUNCTION public.demo_snapshot_build() TO service_role;

REVOKE ALL ON FUNCTION public.demo_snapshot_capture(text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.demo_snapshot_capture(text) TO authenticated; GRANT EXECUTE ON FUNCTION public.demo_snapshot_capture(text) TO service_role;

REVOKE ALL ON FUNCTION public.dependency_monitor_summary() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.dependency_monitor_summary() TO service_role; GRANT EXECUTE ON FUNCTION public.dependency_monitor_summary() TO authenticated;

REVOKE ALL ON FUNCTION public.dependency_scan_ingest(jsonb,text,timestamp with time zone) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.dependency_scan_ingest(jsonb,text,timestamp with time zone) TO service_role;

REVOKE ALL ON FUNCTION public.editor_quadrants_set(uuid,text[]) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.editor_quadrants_set(uuid,text[]) TO authenticated; GRANT EXECUTE ON FUNCTION public.editor_quadrants_set(uuid,text[]) TO service_role;

REVOKE ALL ON FUNCTION public.evaluation_reminder_config() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.evaluation_reminder_config() TO service_role; GRANT EXECUTE ON FUNCTION public.evaluation_reminder_config() TO authenticated;

REVOKE ALL ON FUNCTION public.evaluation_reminder_email_claim() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.evaluation_reminder_email_claim() TO service_role;

REVOKE ALL ON FUNCTION public.evaluation_reminder_plan(date,integer) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.evaluation_reminder_plan(date,integer) TO service_role;

REVOKE ALL ON FUNCTION public.evaluation_reminder_preview(integer) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.evaluation_reminder_preview(integer) TO service_role; GRANT EXECUTE ON FUNCTION public.evaluation_reminder_preview(integer) TO authenticated;

REVOKE ALL ON FUNCTION public.evaluation_reminder_require_admin() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.evaluation_reminder_require_admin() TO service_role;

REVOKE ALL ON FUNCTION public.evaluation_reminder_run() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.evaluation_reminder_run() TO service_role;

REVOKE ALL ON FUNCTION public.evaluation_reminder_save(integer,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.evaluation_reminder_save(integer,text) TO service_role; GRANT EXECUTE ON FUNCTION public.evaluation_reminder_save(integer,text) TO authenticated;

REVOKE ALL ON FUNCTION public.feature_actor_names(uuid[]) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.feature_actor_names(uuid[]) TO authenticated; GRANT EXECUTE ON FUNCTION public.feature_actor_names(uuid[]) TO service_role;

REVOKE ALL ON FUNCTION public.feature_allowed(text,uuid,text[]) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.feature_allowed(text,uuid,text[]) TO authenticated; GRANT EXECUTE ON FUNCTION public.feature_allowed(text,uuid,text[]) TO service_role; GRANT EXECUTE ON FUNCTION public.feature_allowed(text,uuid,text[]) TO anon;

REVOKE ALL ON FUNCTION public.feature_enabled(text,text[]) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.feature_enabled(text,text[]) TO authenticated; GRANT EXECUTE ON FUNCTION public.feature_enabled(text,text[]) TO service_role; GRANT EXECUTE ON FUNCTION public.feature_enabled(text,text[]) TO anon;

REVOKE ALL ON FUNCTION public.feature_event_immutable() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.feature_event_immutable() TO service_role;

REVOKE ALL ON FUNCTION public.feature_flag_set(jsonb,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.feature_flag_set(jsonb,text) TO authenticated; GRANT EXECUTE ON FUNCTION public.feature_flag_set(jsonb,text) TO service_role;

REVOKE ALL ON FUNCTION public.feature_flags_admin() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.feature_flags_admin() TO authenticated; GRANT EXECUTE ON FUNCTION public.feature_flags_admin() TO service_role;

REVOKE ALL ON FUNCTION public.feature_require(text,uuid) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.feature_require(text,uuid) TO authenticated; GRANT EXECUTE ON FUNCTION public.feature_require(text,uuid) TO service_role; GRANT EXECUTE ON FUNCTION public.feature_require(text,uuid) TO anon;

REVOKE ALL ON FUNCTION public.feature_require_operation(text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.feature_require_operation(text) TO authenticated; GRANT EXECUTE ON FUNCTION public.feature_require_operation(text) TO service_role; GRANT EXECUTE ON FUNCTION public.feature_require_operation(text) TO anon;

REVOKE ALL ON FUNCTION public.feature_table_write_gate() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.feature_table_write_gate() TO service_role;

REVOKE ALL ON FUNCTION public.governance_next_stage(text,boolean) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.governance_next_stage(text,boolean) TO authenticated; GRANT EXECUTE ON FUNCTION public.governance_next_stage(text,boolean) TO service_role;

REVOKE ALL ON FUNCTION public.governance_policy_save(integer,boolean,boolean,boolean,jsonb) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.governance_policy_save(integer,boolean,boolean,boolean,jsonb) TO authenticated; GRANT EXECUTE ON FUNCTION public.governance_policy_save(integer,boolean,boolean,boolean,jsonb) TO service_role;

REVOKE ALL ON FUNCTION public.governance_reviewers() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.governance_reviewers() TO authenticated; GRANT EXECUTE ON FUNCTION public.governance_reviewers() TO service_role;

REVOKE ALL ON FUNCTION public.governance_set_git_sync_mode(text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.governance_set_git_sync_mode(text) TO authenticated; GRANT EXECUTE ON FUNCTION public.governance_set_git_sync_mode(text) TO service_role;

REVOKE ALL ON FUNCTION public.governance_set_static_sync_secret(boolean) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.governance_set_static_sync_secret(boolean) TO service_role; GRANT EXECUTE ON FUNCTION public.governance_set_static_sync_secret(boolean) TO authenticated;

REVOKE ALL ON FUNCTION public.guard_last_admin() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.guard_last_admin() TO authenticated; GRANT EXECUTE ON FUNCTION public.guard_last_admin() TO service_role;

REVOKE ALL ON FUNCTION public.handle_first_admin() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.handle_first_admin() TO service_role;

REVOKE ALL ON FUNCTION public.has_role(uuid,app_role) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.has_role(uuid,app_role) TO authenticated; GRANT EXECUTE ON FUNCTION public.has_role(uuid,app_role) TO service_role;

REVOKE ALL ON FUNCTION public.history_date(text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.history_date(text) TO service_role;

REVOKE ALL ON FUNCTION public.hold_compliance_report() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.hold_compliance_report() TO service_role; GRANT EXECUTE ON FUNCTION public.hold_compliance_report() TO authenticated;

REVOKE ALL ON FUNCTION public.home_layout_color_valid(jsonb) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.home_layout_color_valid(jsonb) TO service_role;

REVOKE ALL ON FUNCTION public.home_layout_default() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.home_layout_default() TO service_role;

REVOKE ALL ON FUNCTION public.home_layout_read() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.home_layout_read() TO service_role; GRANT EXECUTE ON FUNCTION public.home_layout_read() TO authenticated;

REVOKE ALL ON FUNCTION public.home_layout_save(jsonb,timestamp with time zone,text,text,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.home_layout_save(jsonb,timestamp with time zone,text,text,text) TO service_role; GRANT EXECUTE ON FUNCTION public.home_layout_save(jsonb,timestamp with time zone,text,text,text) TO authenticated;

REVOKE ALL ON FUNCTION public.home_layout_valid(jsonb) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.home_layout_valid(jsonb) TO service_role;

REVOKE ALL ON FUNCTION public.home_layout_write_guard() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.home_layout_write_guard() TO service_role;

REVOKE ALL ON FUNCTION public.ingest_radar_event(text,text,text,integer) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.ingest_radar_event(text,text,text,integer) TO service_role;

REVOKE ALL ON FUNCTION public.insights_require_admin() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.insights_require_admin() TO service_role;

REVOKE ALL ON FUNCTION public.integration_audit() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.integration_audit() TO authenticated; GRANT EXECUTE ON FUNCTION public.integration_audit() TO service_role;

REVOKE ALL ON FUNCTION public.integration_connectors_guard() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.integration_connectors_guard() TO authenticated; GRANT EXECUTE ON FUNCTION public.integration_connectors_guard() TO service_role;

REVOKE ALL ON FUNCTION public.is_active_admin(uuid) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.is_active_admin(uuid) TO authenticated; GRANT EXECUTE ON FUNCTION public.is_active_admin(uuid) TO service_role;

REVOKE ALL ON FUNCTION public.is_not_suspended(uuid) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.is_not_suspended(uuid) TO authenticated; GRANT EXECUTE ON FUNCTION public.is_not_suspended(uuid) TO service_role;

REVOKE ALL ON FUNCTION public.is_role_holder(uuid) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.is_role_holder(uuid) TO authenticated; GRANT EXECUTE ON FUNCTION public.is_role_holder(uuid) TO service_role;

REVOKE ALL ON FUNCTION public.item_comment_add(text,text,uuid) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.item_comment_add(text,text,uuid) TO service_role; GRANT EXECUTE ON FUNCTION public.item_comment_add(text,text,uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.item_comment_edit(uuid,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.item_comment_edit(uuid,text) TO service_role; GRANT EXECUTE ON FUNCTION public.item_comment_edit(uuid,text) TO authenticated;

REVOKE ALL ON FUNCTION public.item_comment_hide(uuid,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.item_comment_hide(uuid,text) TO service_role; GRANT EXECUTE ON FUNCTION public.item_comment_hide(uuid,text) TO authenticated;

REVOKE ALL ON FUNCTION public.item_comment_unhide(uuid) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.item_comment_unhide(uuid) TO service_role; GRANT EXECUTE ON FUNCTION public.item_comment_unhide(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.log_client_signin() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.log_client_signin() TO authenticated; GRANT EXECUTE ON FUNCTION public.log_client_signin() TO service_role;

REVOKE ALL ON FUNCTION public.log_radar_change() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.log_radar_change() TO authenticated; GRANT EXECUTE ON FUNCTION public.log_radar_change() TO service_role;

REVOKE ALL ON FUNCTION public.log_role_change() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.log_role_change() TO authenticated; GRANT EXECUTE ON FUNCTION public.log_role_change() TO service_role;

REVOKE ALL ON FUNCTION public.notifications_mark_read(bigint[]) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.notifications_mark_read(bigint[]) TO authenticated; GRANT EXECUTE ON FUNCTION public.notifications_mark_read(bigint[]) TO service_role;

REVOKE ALL ON FUNCTION public.notify_enqueue(text,text,text,text,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.notify_enqueue(text,text,text,text,text) TO service_role;

REVOKE ALL ON FUNCTION public.notify_fanout(notification_outbox) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.notify_fanout(notification_outbox) TO service_role;

REVOKE ALL ON FUNCTION public.notify_on_change_event() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.notify_on_change_event() TO authenticated; GRANT EXECUTE ON FUNCTION public.notify_on_change_event() TO service_role;

REVOKE ALL ON FUNCTION public.notify_on_publication() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.notify_on_publication() TO authenticated; GRANT EXECUTE ON FUNCTION public.notify_on_publication() TO service_role;

REVOKE ALL ON FUNCTION public.notify_process(notification_outbox) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.notify_process(notification_outbox) TO service_role;

REVOKE ALL ON FUNCTION public.notify_request_owner(technology_requests,text,text,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.notify_request_owner(technology_requests,text,text,text) TO service_role;

REVOKE ALL ON FUNCTION public.notify_request_stage_change_f5() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.notify_request_stage_change_f5() TO authenticated; GRANT EXECUTE ON FUNCTION public.notify_request_stage_change_f5() TO service_role;

REVOKE ALL ON FUNCTION public.notify_retry_pending() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.notify_retry_pending() TO service_role;

REVOKE ALL ON FUNCTION public.notify_users(uuid[],text,text,text,text,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.notify_users(uuid[],text,text,text,text,text) TO service_role;

REVOKE ALL ON FUNCTION public.operational_health() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.operational_health() TO authenticated; GRANT EXECUTE ON FUNCTION public.operational_health() TO service_role;

REVOKE ALL ON FUNCTION public.ops_access() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.ops_access() TO service_role; GRANT EXECUTE ON FUNCTION public.ops_access() TO authenticated;

REVOKE ALL ON FUNCTION public.ops_capture_integration_failure() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.ops_capture_integration_failure() TO service_role;

REVOKE ALL ON FUNCTION public.ops_error_record(text,text,text,text,text,text,text,text,text,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.ops_error_record(text,text,text,text,text,text,text,text,text,text) TO service_role;

REVOKE ALL ON FUNCTION public.ops_error_set_status(uuid,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.ops_error_set_status(uuid,text) TO service_role; GRANT EXECUTE ON FUNCTION public.ops_error_set_status(uuid,text) TO authenticated;

REVOKE ALL ON FUNCTION public.ops_errors_search(timestamp with time zone,timestamp with time zone,text[],text[],text[],text,text,text,uuid,integer,integer) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.ops_errors_search(timestamp with time zone,timestamp with time zone,text[],text[],text[],text,text,text,uuid,integer,integer) TO service_role; GRANT EXECUTE ON FUNCTION public.ops_errors_search(timestamp with time zone,timestamp with time zone,text[],text[],text[],text,text,text,uuid,integer,integer) TO authenticated;

REVOKE ALL ON FUNCTION public.ops_errors_summary(timestamp with time zone,timestamp with time zone) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.ops_errors_summary(timestamp with time zone,timestamp with time zone) TO service_role; GRANT EXECUTE ON FUNCTION public.ops_errors_summary(timestamp with time zone,timestamp with time zone) TO authenticated;

REVOKE ALL ON FUNCTION public.ops_health_record(text,text,integer,text,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.ops_health_record(text,text,integer,text,text) TO service_role;

REVOKE ALL ON FUNCTION public.ops_health_summary(integer) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.ops_health_summary(integer) TO service_role; GRANT EXECUTE ON FUNCTION public.ops_health_summary(integer) TO authenticated;

REVOKE ALL ON FUNCTION public.ops_history_lock() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.ops_history_lock() TO service_role;

REVOKE ALL ON FUNCTION public.ops_monitoring_prune(boolean) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.ops_monitoring_prune(boolean) TO service_role;

REVOKE ALL ON FUNCTION public.ops_monitoring_prune_preview() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.ops_monitoring_prune_preview() TO service_role; GRANT EXECUTE ON FUNCTION public.ops_monitoring_prune_preview() TO authenticated;

REVOKE ALL ON FUNCTION public.ops_notify_admins(text,text,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.ops_notify_admins(text,text,text) TO service_role;

REVOKE ALL ON FUNCTION public.ops_require() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.ops_require() TO service_role;

REVOKE ALL ON FUNCTION public.ops_require_admin() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.ops_require_admin() TO service_role;

REVOKE ALL ON FUNCTION public.ops_service_config_set(text,integer,integer,integer,integer,integer,boolean,boolean) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.ops_service_config_set(text,integer,integer,integer,integer,integer,boolean,boolean) TO service_role; GRANT EXECUTE ON FUNCTION public.ops_service_config_set(text,integer,integer,integer,integer,integer,boolean,boolean) TO authenticated;

REVOKE ALL ON FUNCTION public.ops_services_due(boolean) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.ops_services_due(boolean) TO service_role;

REVOKE ALL ON FUNCTION public.perm_can_quadrant(uuid,text,boolean) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.perm_can_quadrant(uuid,text,boolean) TO service_role; GRANT EXECUTE ON FUNCTION public.perm_can_quadrant(uuid,text,boolean) TO authenticated;

REVOKE ALL ON FUNCTION public.perm_can_service(uuid,text,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.perm_can_service(uuid,text,text) TO service_role; GRANT EXECUTE ON FUNCTION public.perm_can_service(uuid,text,text) TO authenticated;

REVOKE ALL ON FUNCTION public.perm_can_technology(uuid,text,boolean) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.perm_can_technology(uuid,text,boolean) TO service_role; GRANT EXECUTE ON FUNCTION public.perm_can_technology(uuid,text,boolean) TO authenticated;

REVOKE ALL ON FUNCTION public.perm_categories_sync_trigger() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.perm_categories_sync_trigger() TO service_role;

REVOKE ALL ON FUNCTION public.perm_group_delete(uuid) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.perm_group_delete(uuid) TO service_role; GRANT EXECUTE ON FUNCTION public.perm_group_delete(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.perm_group_save(uuid,text,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.perm_group_save(uuid,text,text) TO service_role; GRANT EXECUTE ON FUNCTION public.perm_group_save(uuid,text,text) TO authenticated;

REVOKE ALL ON FUNCTION public.perm_group_set_members(uuid,uuid[]) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.perm_group_set_members(uuid,uuid[]) TO service_role; GRANT EXECUTE ON FUNCTION public.perm_group_set_members(uuid,uuid[]) TO authenticated;

REVOKE ALL ON FUNCTION public.perm_level_rank(text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.perm_level_rank(text) TO service_role; GRANT EXECUTE ON FUNCTION public.perm_level_rank(text) TO authenticated;

REVOKE ALL ON FUNCTION public.perm_live(timestamp with time zone) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.perm_live(timestamp with time zone) TO service_role; GRANT EXECUTE ON FUNCTION public.perm_live(timestamp with time zone) TO authenticated;

REVOKE ALL ON FUNCTION public.perm_my_denied_services() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.perm_my_denied_services() TO service_role; GRANT EXECUTE ON FUNCTION public.perm_my_denied_services() TO authenticated;

REVOKE ALL ON FUNCTION public.perm_my_locked_technologies() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.perm_my_locked_technologies() TO service_role; GRANT EXECUTE ON FUNCTION public.perm_my_locked_technologies() TO authenticated;

REVOKE ALL ON FUNCTION public.perm_my_services() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.perm_my_services() TO service_role; GRANT EXECUTE ON FUNCTION public.perm_my_services() TO authenticated;

REVOKE ALL ON FUNCTION public.perm_radar_items_guard() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.perm_radar_items_guard() TO service_role;

REVOKE ALL ON FUNCTION public.perm_requests_guard() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.perm_requests_guard() TO service_role;

REVOKE ALL ON FUNCTION public.perm_require_admin() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.perm_require_admin() TO service_role;

REVOKE ALL ON FUNCTION public.perm_require_service(text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.perm_require_service(text) TO service_role; GRANT EXECUTE ON FUNCTION public.perm_require_service(text) TO authenticated;

REVOKE ALL ON FUNCTION public.perm_service_denied(uuid,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.perm_service_denied(uuid,text) TO service_role;

REVOKE ALL ON FUNCTION public.perm_service_level(uuid,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.perm_service_level(uuid,text) TO service_role; GRANT EXECUTE ON FUNCTION public.perm_service_level(uuid,text) TO authenticated;

REVOKE ALL ON FUNCTION public.perm_set_quadrant_grant(text,uuid,text,text,timestamp with time zone) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.perm_set_quadrant_grant(text,uuid,text,text,timestamp with time zone) TO service_role; GRANT EXECUTE ON FUNCTION public.perm_set_quadrant_grant(text,uuid,text,text,timestamp with time zone) TO authenticated;

REVOKE ALL ON FUNCTION public.perm_set_service_grant(text,uuid,text,text,timestamp with time zone) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.perm_set_service_grant(text,uuid,text,text,timestamp with time zone) TO service_role; GRANT EXECUTE ON FUNCTION public.perm_set_service_grant(text,uuid,text,text,timestamp with time zone) TO authenticated;

REVOKE ALL ON FUNCTION public.perm_set_technology_grant(text,uuid,text,text,timestamp with time zone) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.perm_set_technology_grant(text,uuid,text,text,timestamp with time zone) TO service_role; GRANT EXECUTE ON FUNCTION public.perm_set_technology_grant(text,uuid,text,text,timestamp with time zone) TO authenticated;

REVOKE ALL ON FUNCTION public.perm_set_user_groups(uuid,uuid[]) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.perm_set_user_groups(uuid,uuid[]) TO service_role; GRANT EXECUTE ON FUNCTION public.perm_set_user_groups(uuid,uuid[]) TO authenticated;

REVOKE ALL ON FUNCTION public.perm_sync_quadrant_groups() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.perm_sync_quadrant_groups() TO service_role; GRANT EXECUTE ON FUNCTION public.perm_sync_quadrant_groups() TO authenticated;

REVOKE ALL ON FUNCTION public.perm_sync_quadrant_groups_core() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.perm_sync_quadrant_groups_core() TO service_role;

REVOKE ALL ON FUNCTION public.perm_technology_locked(uuid,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.perm_technology_locked(uuid,text) TO service_role;

REVOKE ALL ON FUNCTION public.r11_may_inspect(uuid) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.r11_may_inspect(uuid) TO service_role;

REVOKE ALL ON FUNCTION public.radar_change_events_immutable() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.radar_change_events_immutable() TO authenticated; GRANT EXECUTE ON FUNCTION public.radar_change_events_immutable() TO service_role;

REVOKE ALL ON FUNCTION public.radar_config_public() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.radar_config_public() TO authenticated; GRANT EXECUTE ON FUNCTION public.radar_config_public() TO service_role; GRANT EXECUTE ON FUNCTION public.radar_config_public() TO anon;

REVOKE ALL ON FUNCTION public.radar_config_validate_logo() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.radar_config_validate_logo() TO service_role;

REVOKE ALL ON FUNCTION public.radar_create_draft(text,date,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.radar_create_draft(text,date,text) TO service_role;

REVOKE ALL ON FUNCTION public.radar_current_publication_refresh() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.radar_current_publication_refresh() TO authenticated; GRANT EXECUTE ON FUNCTION public.radar_current_publication_refresh() TO service_role;

REVOKE ALL ON FUNCTION public.radar_discard_draft(uuid) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.radar_discard_draft(uuid) TO service_role;

REVOKE ALL ON FUNCTION public.radar_import_batch(text,jsonb,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.radar_import_batch(text,jsonb,text) TO authenticated; GRANT EXECUTE ON FUNCTION public.radar_import_batch(text,jsonb,text) TO service_role;

REVOKE ALL ON FUNCTION public.radar_item_status_dates() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.radar_item_status_dates() TO service_role; GRANT EXECUTE ON FUNCTION public.radar_item_status_dates() TO anon; GRANT EXECUTE ON FUNCTION public.radar_item_status_dates() TO authenticated;

REVOKE ALL ON FUNCTION public.radar_items_bump_revision() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.radar_items_bump_revision() TO authenticated; GRANT EXECUTE ON FUNCTION public.radar_items_bump_revision() TO service_role;

REVOKE ALL ON FUNCTION public.radar_items_quadrant_guard() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.radar_items_quadrant_guard() TO service_role;

REVOKE ALL ON FUNCTION public.radar_items_record_event() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.radar_items_record_event() TO authenticated; GRANT EXECUTE ON FUNCTION public.radar_items_record_event() TO service_role;

REVOKE ALL ON FUNCTION public.radar_logo_valid(jsonb) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.radar_logo_valid(jsonb) TO service_role; GRANT EXECUTE ON FUNCTION public.radar_logo_valid(jsonb) TO authenticated;

REVOKE ALL ON FUNCTION public.radar_metrics(date,date,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.radar_metrics(date,date,text) TO authenticated; GRANT EXECUTE ON FUNCTION public.radar_metrics(date,date,text) TO service_role;

REVOKE ALL ON FUNCTION public.radar_mutate_item(text,jsonb,integer,text,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.radar_mutate_item(text,jsonb,integer,text,text) TO service_role; GRANT EXECUTE ON FUNCTION public.radar_mutate_item(text,jsonb,integer,text,text) TO authenticated;

REVOKE ALL ON FUNCTION public.radar_prepublish_check() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.radar_prepublish_check() TO authenticated; GRANT EXECUTE ON FUNCTION public.radar_prepublish_check() TO service_role;

REVOKE ALL ON FUNCTION public.radar_publications_immutable() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.radar_publications_immutable() TO authenticated; GRANT EXECUTE ON FUNCTION public.radar_publications_immutable() TO service_role;

REVOKE ALL ON FUNCTION public.radar_publish(uuid) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.radar_publish(uuid) TO service_role;

REVOKE ALL ON FUNCTION public.radar_refresh_public() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.radar_refresh_public() TO service_role;

REVOKE ALL ON FUNCTION public.radar_relations_public() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.radar_relations_public() TO service_role; GRANT EXECUTE ON FUNCTION public.radar_relations_public() TO anon; GRANT EXECUTE ON FUNCTION public.radar_relations_public() TO authenticated;

REVOKE ALL ON FUNCTION public.radar_replace_all(text,jsonb,jsonb,jsonb,text,boolean) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.radar_replace_all(text,jsonb,jsonb,jsonb,text,boolean) TO authenticated; GRANT EXECUTE ON FUNCTION public.radar_replace_all(text,jsonb,jsonb,jsonb,text,boolean) TO service_role;

REVOKE ALL ON FUNCTION public.radar_restore_snapshot(uuid,text,boolean) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.radar_restore_snapshot(uuid,text,boolean) TO authenticated; GRANT EXECUTE ON FUNCTION public.radar_restore_snapshot(uuid,text,boolean) TO service_role;

REVOKE ALL ON FUNCTION public.radar_set_current_edition(uuid,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.radar_set_current_edition(uuid,text) TO service_role;

REVOKE ALL ON FUNCTION public.radar_set_publish_policy(boolean) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.radar_set_publish_policy(boolean) TO authenticated; GRANT EXECUTE ON FUNCTION public.radar_set_publish_policy(boolean) TO service_role;

REVOKE ALL ON FUNCTION public.radar_sso_domain() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.radar_sso_domain() TO service_role;

REVOKE ALL ON FUNCTION public.radar_sync_batch(jsonb,text,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.radar_sync_batch(jsonb,text,text) TO service_role;

REVOKE ALL ON FUNCTION public.radar_sync_git(jsonb,text,text,boolean) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.radar_sync_git(jsonb,text,text,boolean) TO service_role;

REVOKE ALL ON FUNCTION public.radar_validate_item_fields(jsonb) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.radar_validate_item_fields(jsonb) TO service_role;

REVOKE ALL ON FUNCTION public.recovery_admin_eligible(uuid) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.recovery_admin_eligible(uuid) TO service_role;

REVOKE ALL ON FUNCTION public.recovery_attempt_hit(text,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.recovery_attempt_hit(text,text) TO service_role;

REVOKE ALL ON FUNCTION public.reply_technology_request(uuid,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.reply_technology_request(uuid,text) TO authenticated; GRANT EXECUTE ON FUNCTION public.reply_technology_request(uuid,text) TO service_role;

REVOKE ALL ON FUNCTION public.request_act(uuid,text,text,integer,uuid,boolean) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.request_act(uuid,text,text,integer,uuid,boolean) TO authenticated; GRANT EXECUTE ON FUNCTION public.request_act(uuid,text,text,integer,uuid,boolean) TO service_role;

REVOKE ALL ON FUNCTION public.request_committee_agenda_sync() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.request_committee_agenda_sync() TO service_role;

REVOKE ALL ON FUNCTION public.request_committee_finalize() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.request_committee_finalize() TO service_role;

REVOKE ALL ON FUNCTION public.request_decisions_immutable() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.request_decisions_immutable() TO authenticated; GRANT EXECUTE ON FUNCTION public.request_decisions_immutable() TO service_role;

REVOKE ALL ON FUNCTION public.request_owner_eligible(uuid) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.request_owner_eligible(uuid) TO service_role; GRANT EXECUTE ON FUNCTION public.request_owner_eligible(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.request_payload_check(text,text,jsonb) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.request_payload_check(text,text,jsonb) TO service_role;

REVOKE ALL ON FUNCTION public.request_reply_authors(uuid) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.request_reply_authors(uuid) TO authenticated; GRANT EXECUTE ON FUNCTION public.request_reply_authors(uuid) TO service_role;

REVOKE ALL ON FUNCTION public.request_review_mark() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.request_review_mark() TO service_role;

REVOKE ALL ON FUNCTION public.request_review_started(uuid[]) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.request_review_started(uuid[]) TO service_role; GRANT EXECUTE ON FUNCTION public.request_review_started(uuid[]) TO authenticated;

REVOKE ALL ON FUNCTION public.request_sla_get() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.request_sla_get() TO service_role; GRANT EXECUTE ON FUNCTION public.request_sla_get() TO authenticated;

REVOKE ALL ON FUNCTION public.request_sla_save(integer,integer,integer,integer) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.request_sla_save(integer,integer,integer,integer) TO service_role; GRANT EXECUTE ON FUNCTION public.request_sla_save(integer,integer,integer,integer) TO authenticated;

REVOKE ALL ON FUNCTION public.request_track_announce(technology_requests,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.request_track_announce(technology_requests,text) TO service_role;

REVOKE ALL ON FUNCTION public.request_track_notify() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.request_track_notify() TO service_role;

REVOKE ALL ON FUNCTION public.request_track_stage(technology_requests) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.request_track_stage(technology_requests) TO service_role;

REVOKE ALL ON FUNCTION public.request_update(uuid,jsonb,integer) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.request_update(uuid,jsonb,integer) TO service_role; GRANT EXECUTE ON FUNCTION public.request_update(uuid,jsonb,integer) TO authenticated;

REVOKE ALL ON FUNCTION public.request_update_email_claim(integer) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.request_update_email_claim(integer) TO service_role;

REVOKE ALL ON FUNCTION public.request_update_email_enqueue(technology_requests,text,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.request_update_email_enqueue(technology_requests,text,text) TO service_role;

REVOKE ALL ON FUNCTION public.request_withdraw(uuid,text,integer) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.request_withdraw(uuid,text,integer) TO service_role; GRANT EXECUTE ON FUNCTION public.request_withdraw(uuid,text,integer) TO authenticated;

REVOKE ALL ON FUNCTION public.retention_prune(boolean) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.retention_prune(boolean) TO service_role;

REVOKE ALL ON FUNCTION public.review_complete(text,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.review_complete(text,text) TO authenticated; GRANT EXECUTE ON FUNCTION public.review_complete(text,text) TO service_role;

REVOKE ALL ON FUNCTION public.review_cycle_set(text,text,integer) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.review_cycle_set(text,text,integer) TO authenticated; GRANT EXECUTE ON FUNCTION public.review_cycle_set(text,text,integer) TO service_role;

REVOKE ALL ON FUNCTION public.review_date_from_assessment() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.review_date_from_assessment() TO service_role;

REVOKE ALL ON FUNCTION public.review_date_from_item() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.review_date_from_item() TO service_role;

REVOKE ALL ON FUNCTION public.review_date_from_stewardship() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.review_date_from_stewardship() TO service_role;

REVOKE ALL ON FUNCTION public.review_events_append_only() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.review_events_append_only() TO authenticated; GRANT EXECUTE ON FUNCTION public.review_events_append_only() TO service_role;

REVOKE ALL ON FUNCTION public.review_extend(text,date,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.review_extend(text,date,text) TO authenticated; GRANT EXECUTE ON FUNCTION public.review_extend(text,date,text) TO service_role;

REVOKE ALL ON FUNCTION public.review_notify_overdue() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.review_notify_overdue() TO authenticated; GRANT EXECUTE ON FUNCTION public.review_notify_overdue() TO service_role;

REVOKE ALL ON FUNCTION public.review_technology_request(uuid,text,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.review_technology_request(uuid,text,text) TO service_role;

REVOKE ALL ON FUNCTION public.revoke_user_sessions(uuid) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.revoke_user_sessions(uuid) TO service_role;

REVOKE ALL ON FUNCTION public.ring_rank(text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.ring_rank(text) TO authenticated; GRANT EXECUTE ON FUNCTION public.ring_rank(text) TO service_role;

REVOKE ALL ON FUNCTION public.sanitize_radar_item(jsonb) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.sanitize_radar_item(jsonb) TO authenticated; GRANT EXECUTE ON FUNCTION public.sanitize_radar_item(jsonb) TO service_role;

REVOKE ALL ON FUNCTION public.saved_views_audit() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.saved_views_audit() TO authenticated; GRANT EXECUTE ON FUNCTION public.saved_views_audit() TO service_role;

REVOKE ALL ON FUNCTION public.saved_views_touch() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.saved_views_touch() TO authenticated; GRANT EXECUTE ON FUNCTION public.saved_views_touch() TO service_role;

REVOKE ALL ON FUNCTION public.search_query_normalize(text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.search_query_normalize(text) TO service_role;

REVOKE ALL ON FUNCTION public.search_query_storable(text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.search_query_storable(text) TO service_role;

REVOKE ALL ON FUNCTION public.security_access() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.security_access() TO service_role; GRANT EXECUTE ON FUNCTION public.security_access() TO authenticated;

REVOKE ALL ON FUNCTION public.security_compliance_overview() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.security_compliance_overview() TO authenticated; GRANT EXECUTE ON FUNCTION public.security_compliance_overview() TO service_role;

REVOKE ALL ON FUNCTION public.security_event_record(text,text,text,text,text,uuid,text,text,text,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.security_event_record(text,text,text,text,text,uuid,text,text,text,text) TO service_role;

REVOKE ALL ON FUNCTION public.security_event_source(timestamp with time zone,timestamp with time zone) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.security_event_source(timestamp with time zone,timestamp with time zone) TO service_role;

REVOKE ALL ON FUNCTION public.security_events_immutable() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.security_events_immutable() TO service_role;

REVOKE ALL ON FUNCTION public.security_events_prune(boolean) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.security_events_prune(boolean) TO service_role;

REVOKE ALL ON FUNCTION public.security_events_search(timestamp with time zone,timestamp with time zone,text[],text[],uuid,text,text,text,integer,integer) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.security_events_search(timestamp with time zone,timestamp with time zone,text[],text[],uuid,text,text,text,integer,integer) TO service_role; GRANT EXECUTE ON FUNCTION public.security_events_search(timestamp with time zone,timestamp with time zone,text[],text[],uuid,text,text,text,integer,integer) TO authenticated;

REVOKE ALL ON FUNCTION public.security_is_viewer(uuid) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.security_is_viewer(uuid) TO service_role;

REVOKE ALL ON FUNCTION public.security_mask_email(text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.security_mask_email(text) TO service_role;

REVOKE ALL ON FUNCTION public.security_require() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.security_require() TO service_role;

REVOKE ALL ON FUNCTION public.security_setting_keys() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.security_setting_keys() TO service_role; GRANT EXECUTE ON FUNCTION public.security_setting_keys() TO authenticated;

REVOKE ALL ON FUNCTION public.security_settings_actor(text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.security_settings_actor(text) TO service_role;

REVOKE ALL ON FUNCTION public.security_settings_guard() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.security_settings_guard() TO service_role;

REVOKE ALL ON FUNCTION public.security_settings_pending() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.security_settings_pending() TO service_role; GRANT EXECUTE ON FUNCTION public.security_settings_pending() TO authenticated;

REVOKE ALL ON FUNCTION public.security_settings_projection(jsonb) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.security_settings_projection(jsonb) TO service_role; GRANT EXECUTE ON FUNCTION public.security_settings_projection(jsonb) TO authenticated;

REVOKE ALL ON FUNCTION public.security_settings_request(jsonb,text,timestamp with time zone) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.security_settings_request(jsonb,text,timestamp with time zone) TO service_role; GRANT EXECUTE ON FUNCTION public.security_settings_request(jsonb,text,timestamp with time zone) TO authenticated;

REVOKE ALL ON FUNCTION public.security_settings_restore_preserve() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.security_settings_restore_preserve() TO service_role;

REVOKE ALL ON FUNCTION public.security_settings_review(uuid,boolean,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.security_settings_review(uuid,boolean,text) TO service_role; GRANT EXECUTE ON FUNCTION public.security_settings_review(uuid,boolean,text) TO authenticated;

REVOKE ALL ON FUNCTION public.security_settings_update(jsonb,text,timestamp with time zone,uuid) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.security_settings_update(jsonb,text,timestamp with time zone,uuid) TO service_role; GRANT EXECUTE ON FUNCTION public.security_settings_update(jsonb,text,timestamp with time zone,uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.security_settings_validate(jsonb) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.security_settings_validate(jsonb) TO service_role;

REVOKE ALL ON FUNCTION public.security_settings_weakens(jsonb,jsonb) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.security_settings_weakens(jsonb,jsonb) TO service_role;

REVOKE ALL ON FUNCTION public.security_signup_rank(jsonb) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.security_signup_rank(jsonb) TO service_role;

REVOKE ALL ON FUNCTION public.security_summary(timestamp with time zone,timestamp with time zone) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.security_summary(timestamp with time zone,timestamp with time zone) TO service_role; GRANT EXECUTE ON FUNCTION public.security_summary(timestamp with time zone,timestamp with time zone) TO authenticated;

REVOKE ALL ON FUNCTION public.security_viewer_set(uuid,boolean) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.security_viewer_set(uuid,boolean) TO service_role; GRANT EXECUTE ON FUNCTION public.security_viewer_set(uuid,boolean) TO authenticated;

REVOKE ALL ON FUNCTION public.security_viewers_list() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.security_viewers_list() TO service_role; GRANT EXECUTE ON FUNCTION public.security_viewers_list() TO authenticated;

REVOKE ALL ON FUNCTION public.session_policy_ok(uuid,app_role) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.session_policy_ok(uuid,app_role) TO authenticated; GRANT EXECUTE ON FUNCTION public.session_policy_ok(uuid,app_role) TO service_role;

REVOKE ALL ON FUNCTION public.set_user_role(uuid,app_role) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.set_user_role(uuid,app_role) TO authenticated; GRANT EXECUTE ON FUNCTION public.set_user_role(uuid,app_role) TO service_role;

REVOKE ALL ON FUNCTION public.signup_email_allowed(text,boolean) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.signup_email_allowed(text,boolean) TO service_role;

REVOKE ALL ON FUNCTION public.stewardship_upsert(text,jsonb,integer,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.stewardship_upsert(text,jsonb,integer,text) TO authenticated; GRANT EXECUTE ON FUNCTION public.stewardship_upsert(text,jsonb,integer,text) TO service_role;

REVOKE ALL ON FUNCTION public.submit_technology_request(text,text,jsonb) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.submit_technology_request(text,text,jsonb) TO authenticated; GRANT EXECUTE ON FUNCTION public.submit_technology_request(text,text,jsonb) TO service_role;

REVOKE ALL ON FUNCTION public.sync_radar_item_public() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.sync_radar_item_public() TO authenticated; GRANT EXECUTE ON FUNCTION public.sync_radar_item_public() TO service_role;

REVOKE ALL ON FUNCTION public.team_owners_admin() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.team_owners_admin() TO service_role; GRANT EXECUTE ON FUNCTION public.team_owners_admin() TO authenticated;

REVOKE ALL ON FUNCTION public.team_upsert(uuid,text,uuid) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.team_upsert(uuid,text,uuid) TO service_role; GRANT EXECUTE ON FUNCTION public.team_upsert(uuid,text,uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.team_usage_hold_notify() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.team_usage_hold_notify() TO service_role;

REVOKE ALL ON FUNCTION public.team_usage_set(uuid,text,text,date,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.team_usage_set(uuid,text,text,date,text) TO service_role; GRANT EXECUTE ON FUNCTION public.team_usage_set(uuid,text,text,date,text) TO authenticated;

REVOKE ALL ON FUNCTION public.team_usage_suggestions() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.team_usage_suggestions() TO service_role; GRANT EXECUTE ON FUNCTION public.team_usage_suggestions() TO authenticated;

REVOKE ALL ON FUNCTION public.team_webhook_enqueue() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.team_webhook_enqueue() TO authenticated; GRANT EXECUTE ON FUNCTION public.team_webhook_enqueue() TO service_role;

REVOKE ALL ON FUNCTION public.tech_feedback_report(integer) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.tech_feedback_report(integer) TO service_role; GRANT EXECUTE ON FUNCTION public.tech_feedback_report(integer) TO authenticated;

REVOKE ALL ON FUNCTION public.tech_feedback_submit(text,boolean,text[],text,text,uuid) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.tech_feedback_submit(text,boolean,text[],text,text,uuid) TO service_role;

REVOKE ALL ON FUNCTION public.tech_feedback_summary_plan(timestamp with time zone,timestamp with time zone) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.tech_feedback_summary_plan(timestamp with time zone,timestamp with time zone) TO service_role;

REVOKE ALL ON FUNCTION public.tech_feedback_summary_preview() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.tech_feedback_summary_preview() TO service_role; GRANT EXECUTE ON FUNCTION public.tech_feedback_summary_preview() TO authenticated;

REVOKE ALL ON FUNCTION public.tech_feedback_summary_run() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.tech_feedback_summary_run() TO service_role;

REVOKE ALL ON FUNCTION public.technology_access_state_on_item() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.technology_access_state_on_item() TO service_role;

REVOKE ALL ON FUNCTION public.technology_baseline_date(text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.technology_baseline_date(text) TO service_role;

REVOKE ALL ON FUNCTION public.technology_cybersecurity_set(uuid,boolean) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.technology_cybersecurity_set(uuid,boolean) TO service_role; GRANT EXECUTE ON FUNCTION public.technology_cybersecurity_set(uuid,boolean) TO authenticated;

REVOKE ALL ON FUNCTION public.technology_cycle_guard() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.technology_cycle_guard() TO service_role;

REVOKE ALL ON FUNCTION public.technology_explicit_quadrant(uuid,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.technology_explicit_quadrant(uuid,text) TO service_role;

REVOKE ALL ON FUNCTION public.technology_item_guard() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.technology_item_guard() TO service_role;

REVOKE ALL ON FUNCTION public.technology_metadata_allowed(uuid,text,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.technology_metadata_allowed(uuid,text,text) TO service_role;

REVOKE ALL ON FUNCTION public.technology_mutate_base(text,jsonb,integer,text,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.technology_mutate_base(text,jsonb,integer,text,text) TO service_role;

REVOKE ALL ON FUNCTION public.technology_owner_set(text,uuid) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.technology_owner_set(text,uuid) TO service_role; GRANT EXECUTE ON FUNCTION public.technology_owner_set(text,uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.technology_patch(text,jsonb,integer,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.technology_patch(text,jsonb,integer,text) TO service_role; GRANT EXECUTE ON FUNCTION public.technology_patch(text,jsonb,integer,text) TO authenticated;

REVOKE ALL ON FUNCTION public.technology_policy_status() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.technology_policy_status() TO service_role; GRANT EXECUTE ON FUNCTION public.technology_policy_status() TO authenticated;

REVOKE ALL ON FUNCTION public.technology_request_apply(uuid) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.technology_requests_defaults() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.technology_requests_defaults() TO authenticated; GRANT EXECUTE ON FUNCTION public.technology_requests_defaults() TO service_role;

REVOKE ALL ON FUNCTION public.technology_review_baseline(text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.technology_review_baseline(text) TO service_role;

REVOKE ALL ON FUNCTION public.technology_review_guard() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.technology_review_guard() TO service_role;

REVOKE ALL ON FUNCTION public.technology_security_allowed(uuid) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.technology_security_allowed(uuid) TO service_role;

REVOKE ALL ON FUNCTION public.technology_validate_review(text,date,date) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.technology_validate_review(text,date,date) TO service_role;

REVOKE ALL ON FUNCTION public.unmet_search_dismiss(text,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.unmet_search_dismiss(text,text) TO service_role; GRANT EXECUTE ON FUNCTION public.unmet_search_dismiss(text,text) TO authenticated;

REVOKE ALL ON FUNCTION public.unmet_search_restore(text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.unmet_search_restore(text) TO service_role; GRANT EXECUTE ON FUNCTION public.unmet_search_restore(text) TO authenticated;

REVOKE ALL ON FUNCTION public.unmet_searches_report(integer,boolean,boolean) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.unmet_searches_report(integer,boolean,boolean) TO service_role; GRANT EXECUTE ON FUNCTION public.unmet_searches_report(integer,boolean,boolean) TO authenticated;

REVOKE ALL ON FUNCTION public.webhook_assessment_enqueue() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.webhook_assessment_enqueue() TO authenticated; GRANT EXECUTE ON FUNCTION public.webhook_assessment_enqueue() TO service_role;

REVOKE ALL ON FUNCTION public.webhook_claim_batch(integer) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.webhook_claim_batch(integer) TO service_role;

REVOKE ALL ON FUNCTION public.webhook_committee_enqueue() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.webhook_committee_enqueue() TO service_role;

REVOKE ALL ON FUNCTION public.webhook_evaluation_enqueue() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.webhook_evaluation_enqueue() TO service_role;

REVOKE ALL ON FUNCTION public.webhook_request_enqueue() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.webhook_request_enqueue() TO service_role;

REVOKE ALL ON FUNCTION public.webhook_retry_dead(bigint) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.webhook_retry_dead(bigint) TO authenticated; GRANT EXECUTE ON FUNCTION public.webhook_retry_dead(bigint) TO service_role;

REVOKE ALL ON FUNCTION public.webhook_wants(text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.webhook_wants(text) TO service_role;

REVOKE ALL ON FUNCTION public.weekly_preference_feature_gate() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.weekly_preference_feature_gate() TO service_role;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated;

ALTER PUBLICATION supabase_realtime ADD TABLE public.feature_flags;

CREATE SCHEMA IF NOT EXISTS drizzle; CREATE TABLE IF NOT EXISTS drizzle.__drizzle_migrations (id serial PRIMARY KEY, hash text NOT NULL, created_at bigint);

INSERT INTO drizzle.__drizzle_migrations(id, hash, created_at) VALUES (1,'6ee9a98edf4ed09bb0f93aa8000724a2f0ebeab87493d991b14cbea867990bf6',1792662036408),(2,'8d652f2fecadb2687f52c20d8dc2773c0dc279226ba72f984b8812444936619c',1792670053281),(3,'4f701626425c85441d7b4b7b095293f47dbe5ab0146848098758a984b13002c9',1792693884704),(4,'1588f8428fa97f14c09de54f802f54b8d99d978f5e1c494274d01f5c573515f0',1792694663776),(5,'4e002175eb078a2d49513e64877c42290c313f60f6ca7217efad074cf6c0bdc6',1793308386135),(6,'6294abeeb186a00c00ac4f1b4f0f4c69aaa75fc9021e75d74f6e136eda4ca59d',1793309903950),(7,'4d188184a596288362564f3dd184742a4b925ceaf7c009be3a87e487a867deda',1793309910716),(8,'ff38a1bd9ad8b7ea4229dc3dfdebbcf6f21223db019bf07be74ad9e128ce9a61',1793309949063),(9,'6ef1e7c5c81b0b7978e56213fdc862fd813bff804143574d1e0f2dce2dd47b16',1793310121187),(10,'2756cc0411ee94c4447c2c2d9350b0284f3d12f83031508c51e4ddaf5082fb38',1793310610062),(11,'df993ae61f9af6c529f7bb09b371d9a420bdd46e0c5fef23498509524d980a75',1793310796277),(12,'d5f7af450132c2d9b39b02df9c2b0bca1a028d9f9122f24266901669077cc5a4',1793311174417),(13,'4ac3107eb7fc3246995779595d6b3bf888f98c738794fb4ba121bd4dc65c0e36',1793311749325),(14,'be02a74a078233d0523a0ba21b5877c896b7180e6bc2f89aab5d344faf84c2a4',1793311785138),(15,'142588728b80f08f2faad0caf7c20dfa36b609b18f2a8a5811bcf098ea1bea35',1793312106462),(16,'6ffa3539289b7dd2a92e2583aa9c7348955dcc7dc9649d05cb0a58e9fbf1ad2d',1793312273404),(17,'c672596a150901283a1fc4818c3e5503cd83744f66bbbdd57d9dc0796432d226',1793312925760),(18,'ecebb990f7621f89810befcc50a20390bff0a2df4a5e1a7b2bcc83191a833026',1793312946660),(19,'3506c6a9dfa383f4e8c73ca1c652d487b9494ffd8f5ebfac088534129fcfd1fa',1793313276767),(20,'9bbdd1fc97b992bde66c1222680cc7020f7ca2c6e26244b8c570e815ad4663bd',1793313951572),(21,'8c607f97ead51c2cbc36a92ebe1db90f7c1b6ba999448ee866c0870356718e2e',1793313979815),(22,'8aee6065471c80730631bab5a975e93ced346d78f82fd3166e1aeb9b5305ca32',1793314042775),(23,'7abe48d4984ba780e44a4f678f8081b9d6801bcb47b4ecc265267310288703ef',1793314162655),(24,'d33c1660492da19f31502678a20830e886f456120394bf7f6cc82c5a08cd82fe',1793314561441),(25,'05f7ce24835af6b472a22ffb4d73c460e3213ce81848c5df4353e3e6afa6e6fe',1793315068924),(26,'e46e21ae21f5b4a1eae4457cbd76512ce99917741f85bfa737edf2cd96f94570',1793316020216),(27,'47ecac2ab20ce0dac596788bddd51fb6b70a80218fb88f5b1859aaa160c8ef7f',1793354091530),(28,'302df5e9a19fea2fe0e91fdcda2ee1ecebe3d4b423e91444083ce388c396d775',1793354386498),(29,'a5ada298ac90da9a209d013e19d536a713f34aaa84dd5f4987ad1cd1d2b97259',1793354485821),(30,'b1c743b09a146740de751696b95fe8654d46821c60baf30cca5297cd4f82b930',1793357155789),(31,'2188a4b85a5245d9a078ae3a72b8f05ee4fc0ab0fb7af423c6bd869a25229f2d',1793381219547),(32,'bdf77820c7ec6fa2500d936bb358213f42a45acf30ad42ac2686bc72a175c74b',1793395310733),(33,'4dfd38104739f1184d7c2d03f4b1224d59b8a59515936a5d7fc3ef9a1930b332',1793396833153),(34,'e18644ef89362dc8991d4ea512042c0da10a051f74e1a4247691f6e0aa1ec6bb',1793397439930),(35,'2843fb58ec3fd57ab46f1910bd2400284a5b55b485cb8bb0475e86b7a4fa8354',1793401525439),(36,'2ed482910c34eaf16c72491e0b49fcedaf54bc87c85687be9ca9da92aa04c415',1793401754866),(37,'8783930fcf3608543c4ba69934c63cdc6ea000a50dad8d44d3667cd8382c88e6',1793401845862),(38,'bdb0adb2d58871ee64944b9b119d9c73c4a16d730bb33424b9601e427c63e8e4',1793436864423),(39,'b61f9fb875d8fc5f31c47fcf486c58c25d5bc07b20a4238b1d4de13b0c9616d1',1793444961572),(40,'1f1780072212c10c4de68aa88de8d3b9955f54ab7c35493cadd7b7931b71fcc5',1793449624793),(41,'d2bf99a3ef088247af572243218cdb826ac24aad7187941194bce60dacbf70bb',1793475028781),(42,'557336b2d01b5b5952f173ac8a7c97a9f5bbe2f35c77c1cf2e8e1c3165333da6',1793483522541),(43,'11cc189e4104553a0a48f378bff2e74ac81dce94bca2f38c41c39c2a867124f5',1793483904020),(44,'170eeaa2c0dff06c1e4832adbd12148de32a3d7a24cb0e4d6a50a658d71485b4',1793483943149),(45,'0620179d8134fbd07215ea217ec1df649afebc321d5d9b3626fb0ebed1409576',1793484047185),(46,'e4763fbd7a7abe894a85479416ca84f86d61ba3889729bcc949774e3746501f2',1793485398423),(47,'778e1a280b5fee2004cde0667adb2cb84a92971b0619d41830bc89367d7f1c1f',1793486799218),(48,'f78f5c98e48985d10f040fd4fb875a670b47a9703f07a442bb5cb86726900034',1793487320864),(49,'65c720f74fdc4831668617b09768644608a1acbc3cdf4b999abc72bbea20a191',1793519480003),(50,'cd4b7c37d4d7d2e9776b322e2c0818ee464d4bb023ec3892231046c4a2bdc268',1793532084751),(51,'0c51a913acf14c2a98eb47aa21e6f782372b27cfb68d0dc01e5aec1176817813',1793532154807),(52,'a222809663ad8305a5413bbcb8ef8911cc2b087a8da669851c14fdcd41cc36a5',1793532410892),(53,'dc4d6a86236bb66c8bfd0834cbe883313f02a0e83feafc3b2cab88a4405ed266',1793533104779),(54,'347566f70f4a2fde5ce301b483fbfa53b0a547c04f63a8634f5aad944439a84d',1793535019309),(55,'2538712f140088bca8163917658a62496853dd05ba64813adaf62a8b828053bd',1793535868089),(56,'0b715fd4acf9e25cc18eb6f9456e5e0c623f4da5788f2cf92ce9d95c2c35dfa1',1793538302002),(57,'9a3652fa669948792fea5d2dee8ef63e4eef1e81e55ee59ffccaa718ac051192',1793538421146),(58,'24cfed2c6f021bb1cf33f0bb5402a0706e839f9a228a079585ecba16438c4b33',1793539409938),(59,'3907b36ea59343498aa7dbfcb87ea96b247dc872d261b6b89d47b821ea6becd7',1793539844976),(60,'efa7dbfefd8e51af188df98fba497a7a17d0dc2f10dbb48d2e5e6e85126e1193',1793547031643),(61,'dde901853a6ebded78795dbb3e05ecadceb11de5e642ab1a27a13fd3058a98c5',1793548955819),(62,'27225593c9833cbcab09572a4812b90cf0d6dc83ae68b5c5e460efe6f1f8379d',1793731732554),(63,'58f420729489cfc99729636e71bce5b7f634120ee58b9cfefd0f06899b4f6906',1793734412459),(64,'e9f58d7591f6d61d2435b7dce509d921fcd849b439f65cca1311547e2646d704',1793734575124),(65,'963d1777f1dfc2e8ed9260f6e3556c829d1f76a7101ac938589671688058efa7',1793735247226),(66,'ac74eb1ce36429682e067bd58f3593e2c1a9ee9b02f85285985854ade753082a',1793740462154),(67,'6fa205f8d1fa9374e7d37c2006c2237c59c8af97aa501c477281a1cf2d4a1dc1',1793782853359),(68,'042a84d2c31f4cbf1d4ba9580ff0000b80d2d3e0df991d0565f0fe9a0a2037fc',1793785898917),(69,'e7fe72c4b408680a92739df70f7a5b67161403bc96d0ce18b45a5f80c9dfb643',1793786418339),(70,'0fb7e35b3b52ecdeb34adc390b4d26f800607e668efe3d0f47e807bd3ef73948',1793786707443),(71,'7677ac9010a05ad5d89f73d90e0e92837f6ba625f1b79a6b460ce6df7eec8354',1793790656111),(72,'3d7a98b0a9b51858205ca01a99b499bcc369e72442f5b663a2138435ae234884',1793792365244),(73,'ca5fdaaeec5643684f6ff8df1cccfcb56df837c2940e240893991e13f9dd5cc6',1793801074383),(74,'86861304ea5d0b7af8ff25927128fc4b7d3771e72da304f691f03db649ffa274',1793801283427),(75,'7510c3e19ec43a260404ac51bb5f3b866ad4fd8ef22e7039b1967eab5d7319da',1793808901101),(76,'fdaaa7c064d553faf25f27dd52614ab934b6ac3275443b3556f3137ff092da01',1793917195515),(77,'3799f36828f38456a839bead441a0e520246e6ef9497e04794d93afa0c55b1f9',1793950277532),(78,'b3307c9b1eaf25cf428c0ec7d8eb1d19098f0ed5252d7e9c147c11673e9769b1',1793959304235),(79,'a3613553aab6a3a9804ea312517706c0e1533f1256d86eb96fff06e6c860b945',1793959670057),(80,'5da7910806001475083e05dc026491eb06b4f07a485a9415488f7660157da5fd',1793960906298),(81,'52e0aa4e7f826e34597e86490b55a12aa5ac4d66fa5719bbb1fb5067906830ee',1793962281122),(82,'d96bf2da4e509c9f1608467b754a8a63fc6dc4a481b91b8e6063606dce5fe63a',1793964420003),(83,'b5905a3ebfe44d0d71261eebf048b5d16ee8c84c2f3860c2ce1fb45fe09b940f',1793970211320),(84,'49ef5c97b8c410e736473ec9554c12906576034fe59a66e4ac1bb98223abf355',1793973129679),(85,'6412c3a9d7ee7a1818fc60b541f29a9fde17ea11cb14ac6c665fbdcfd7fdd62c',1793973183610),(86,'0d0ffc667027fecebc9b1f0a0b3e57e9093d008fa35737acc3e16efff6243241',1793983444136),(87,'beb57ebb82d11d2263b7d3681dbac4d16d36667e23347cc59fb0aa749cbd9d2a',1793983527596),(88,'42e4fe2853999160d906badf9f931769c80308ac47d537f87629ac425ab4f26c',1793983828236),(89,'6a5736c74310dca6610ad07e297737af9f736a2bb751f97a5deb1fff06e68806',1793997009109),(90,'155276215e39b1548419f8b4edfcb033b21eab10cabcee75ff20490d6a455ed2',1794001306336),(91,'b5840aabc74a382bb50afa1c864b57b5ef44f5b5c909dc2dc8d280deb5024935',1794001814185),(92,'e71778592160ce4583db0ccd485898b4f132e5e1cae90cdd7f1e0a8ff7e8e0f6',1794304551590),(93,'ceef0377a1f6ebc7ea0f11cb1806a887ad1e7a7fe9c715e0ab012427790625f3',1794318828451),(94,'d1cf08fb40d4a507bb8706340a05254572051744b9aba3ddc6b0ec9c1932b865',1794341299324),(95,'42f5f5dd90d359e425676131f912f807c46c39ef994d321ea01e901f059779e0',1794343700417),(96,'17750c8616de458fe7d9590c942aeb56df524ab53aa3c6110cc4f145ca6b5733',1794388647814),(97,'af7d1f1d3b5f4eed3fd1e3923f4ea3bc13f2bd0a739df07716be8d8b4a6359b4',1794399947409),(98,'d7212974ac2a4e5a06ea8fbcecddd597bf06d5681452b256ea694ec8270284b2',1794401429089),(99,'05066879ac61db2be7ff04419e4fcdc5a9bbc6219487fde777d48b365b352ae5',1794431763271),(100,'ef1cec7f0be7c3831db1ba37227ea00b78c7ae5970c6b9853651b3008ba83ee4',1794482340094),(101,'7551cf6f0015dd7104b1f41fb3a94cb638c35cff207aa2aa7a5126877d6e9be8',1794482483551),(102,'63e17bf897f0189113c9fd38da16ff8e287f6ded7b21c39da301b70e502361f5',1794484778255),(103,'a7b65caf98207568c99fcb13585551a4964735542c86de5be787d40e6deb8468',1794499230727),(104,'f554ef4d9ba6e89c20ce749967a6aabc91f0e408ab25480f67722171ba089045',1794605064859),(105,'0680c5aa1f276094700b2a337d47f052e832ee047cfc0a7f0fad9b9768160530',1794606452529),(106,'322468ac95650a95f839b2b4dbc6478e8c1c554a17e3d01f6f897e9b4f7c3116',1794614975699),(107,'d13f1b557cbd620cd676b4a53d200c0c6cd182d806d362b7b83979c1968f7ba4',1794618715971),(108,'71432ae71ed3c28f94c4304ffe0caf271a352d76cd996bb1fb1e29b0f9284adf',1794651965792),(109,'7407f05876aa3f307536af81f1fa3857b510c367cff16fc1e9e62b374105024f',1794662667713),(110,'99e65ba9f9e6c2880b30ff80121d25786c999ce294e787a40fe835ef2b83ee5f',1794665576872),(111,'91e2c5aa59a1b90c464701e870d44d6592bc3b327cbcaf80ca91037ed0a2362f',1794665754125),(112,'81efc740cf72509bb080c4ec89957af7de0d80a7f20d8ca742a1c1598da46117',1794671163447),(113,'1f88634f6be50d7c4ba4ea532e0e746e8b39f723526ba59d3046f00667489c34',1794676233738),(114,'33e5adacfd5ebc698c3d81da0caeafc3899e8b7051b6aead206670ebbb2b3793',1794679024941),(115,'a883bccdcd5a1006b5473530ccef2db38f77ecc376f8e54356bfac4c09c202ee',1794751388172),(116,'e69937e84613de407034950690ebe868e7c3e76a1d3deddd341bda2502594dd1',1794944581708),(117,'c1878863addb899b8d71a8dd10277a1b8ee417eb3d0ff556b7a52a5e857c6f56',1794948650119),(118,'a651aeebbcf1acfc8d6b4760ae02d9d9f5327f293c9d484b20433431a81d776a',1794948654937),(119,'d140261384d39321acae4f2397126a82c3bd8855cd65250ce3485333f2ba5e2c',1794950094616),(120,'e651915eba46dc6d720e105853bf60a445a98416726e3e105bd9737911f606af',1794988557885),(121,'a1671f077637d38dc6486d01ed6bb7a3ad75af8ac9ab86e01407ff6c69632ac9',1794989325231),(122,'62bcb432977ba75cd36f0ad37b4d51d82a500c04cfae4095ca7243a939f79a5a',1794991177397); SELECT setval('drizzle.__drizzle_migrations_id_seq', (SELECT max(id) FROM drizzle.__drizzle_migrations));

-- Public holidays (migration 0139): non-working days for targets and monthly jobs.
CREATE TABLE public.public_holidays (
  day date PRIMARY KEY,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid
);
COMMENT ON TABLE public.public_holidays IS 'Official public holidays (non-working days) for working-day targets and monthly jobs.';
REVOKE ALL ON public.public_holidays FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.public_holidays TO service_role;
ALTER TABLE public.public_holidays ENABLE ROW LEVEL SECURITY;

INSERT INTO public.public_holidays(day, name) VALUES
 ('2026-02-22', 'Founding Day'),
 ('2026-03-19', 'Eid al-Fitr'), ('2026-03-20', 'Eid al-Fitr'), ('2026-03-21', 'Eid al-Fitr'), ('2026-03-22', 'Eid al-Fitr'),
 ('2026-05-26', 'Eid al-Adha'), ('2026-05-27', 'Eid al-Adha'), ('2026-05-28', 'Eid al-Adha'), ('2026-05-29', 'Eid al-Adha'),
 ('2026-09-23', 'National Day'),
 ('2027-02-22', 'Founding Day'),
 ('2027-03-09', 'Eid al-Fitr'), ('2027-03-10', 'Eid al-Fitr'), ('2027-03-11', 'Eid al-Fitr'), ('2027-03-12', 'Eid al-Fitr'),
 ('2027-05-15', 'Eid al-Adha'), ('2027-05-16', 'Eid al-Adha'), ('2027-05-17', 'Eid al-Adha'), ('2027-05-18', 'Eid al-Adha'),
 ('2027-09-23', 'National Day')
ON CONFLICT (day) DO NOTHING;

-- Sunday–Thursday and not a listed holiday.
CREATE OR REPLACE FUNCTION public.is_working_day(_d date)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT extract(isodow FROM _d) NOT IN (5, 6)
     AND NOT EXISTS (SELECT 1 FROM public.public_holidays h WHERE h.day = _d)
$$;
REVOKE ALL ON FUNCTION public.is_working_day(date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_working_day(date) TO service_role;

-- Admin-only add/rename and remove; same role, MFA and feature checks as the targets, audited.
CREATE OR REPLACE FUNCTION public.public_holiday_save(_day date, _name text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
 IF auth.uid() IS NULL OR NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
 IF coalesce((SELECT (value->>'requireAdminMfa')::boolean FROM public.radar_config WHERE key='settings'),false) AND coalesce(auth.jwt()->>'aal','')<>'aal2' THEN RAISE EXCEPTION 'mfa_required' USING ERRCODE='42501'; END IF;
 IF NOT public.feature_allowed('request_sla', auth.uid()) THEN RAISE EXCEPTION 'feature_disabled' USING ERRCODE='42501'; END IF;
 IF _day IS NULL OR _day NOT BETWEEN DATE '2020-01-01' AND DATE '2100-12-31'
    OR _name IS NULL OR char_length(btrim(_name)) NOT BETWEEN 1 AND 80 THEN
  RAISE EXCEPTION 'invalid_holiday';
 END IF;
 INSERT INTO public.public_holidays(day, name, created_by) VALUES (_day, btrim(_name), auth.uid())
 ON CONFLICT (day) DO UPDATE SET name = excluded.name;
 PERFORM public.audit_record(auth.uid(),'public_holiday.save','public_holidays','success', to_char(_day,'YYYY-MM-DD')||' '||btrim(_name));
 RETURN public.request_sla_get();
END $function$;
REVOKE ALL ON FUNCTION public.public_holiday_save(date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.public_holiday_save(date, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.public_holiday_remove(_day date)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
 IF auth.uid() IS NULL OR NOT public.is_active_admin(auth.uid()) THEN RAISE EXCEPTION 'not_authorized' USING ERRCODE='42501'; END IF;
 IF coalesce((SELECT (value->>'requireAdminMfa')::boolean FROM public.radar_config WHERE key='settings'),false) AND coalesce(auth.jwt()->>'aal','')<>'aal2' THEN RAISE EXCEPTION 'mfa_required' USING ERRCODE='42501'; END IF;
 IF NOT public.feature_allowed('request_sla', auth.uid()) THEN RAISE EXCEPTION 'feature_disabled' USING ERRCODE='42501'; END IF;
 DELETE FROM public.public_holidays WHERE day = _day;
 IF FOUND THEN
  PERFORM public.audit_record(auth.uid(),'public_holiday.remove','public_holidays','success', to_char(_day,'YYYY-MM-DD'));
 END IF;
 RETURN public.request_sla_get();
END $function$;
REVOKE ALL ON FUNCTION public.public_holiday_remove(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.public_holiday_remove(date) TO authenticated, service_role;


-- Frozen request due dates (migration 0140).
ALTER TABLE public.technology_requests
  ADD COLUMN IF NOT EXISTS sla_stage text,
  ADD COLUMN IF NOT EXISTS sla_entered_at timestamptz,
  ADD COLUMN IF NOT EXISTS sla_due_at timestamptz,
  ADD COLUMN IF NOT EXISTS sla_decision_due_at timestamptz;
COMMENT ON COLUMN public.technology_requests.sla_due_at IS 'Working-day due date of the current tracked stage, frozen when the stage began.';

-- End of the n-th Riyadh working day after the start day (n = 0: end of the start day).
-- Mirrors addWorkingDays in src/lib/request-sla.ts.
CREATE OR REPLACE FUNCTION public.add_working_days(_from timestamptz, _n integer)
 RETURNS timestamptz LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE d date := (_from AT TIME ZONE 'Asia/Riyadh')::date; left_n integer := greatest(0, coalesce(_n, 0));
BEGIN
 WHILE left_n > 0 LOOP
  d := d + 1;
  IF public.is_working_day(d) THEN left_n := left_n - 1; END IF;
 END LOOP;
 RETURN ((d + 1)::timestamp AT TIME ZONE 'Asia/Riyadh') - interval '1 millisecond';
END $$;
REVOKE ALL ON FUNCTION public.add_working_days(timestamptz, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.add_working_days(timestamptz, integer) TO service_role;

CREATE OR REPLACE FUNCTION public.technology_requests_sla_freeze()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE s text := public.request_track_stage(NEW); t public.request_tracking_settings;
BEGIN
 -- Freeze only on a real stage change. An edit inside the same stage keeps what was stored,
 -- including nothing for requests that predate this migration (their dates stay computed).
 IF TG_OP = 'UPDATE' AND s IS NOT DISTINCT FROM public.request_track_stage(OLD) THEN
  NEW.sla_stage := OLD.sla_stage; NEW.sla_entered_at := OLD.sla_entered_at;
  NEW.sla_due_at := OLD.sla_due_at; NEW.sla_decision_due_at := OLD.sla_decision_due_at;
  RETURN NEW;
 END IF;
 SELECT * INTO t FROM public.request_tracking_settings WHERE id;
 NEW.sla_stage := s;
 NEW.sla_entered_at := now();
 NEW.sla_due_at := CASE s
   WHEN 'submitted' THEN public.add_working_days(now(), coalesce(t.sla_submitted, 5))
   WHEN 'in_review' THEN public.add_working_days(now(), coalesce(t.sla_in_review, 10))
   WHEN 'committee' THEN public.add_working_days(now(), coalesce(t.sla_committee, 10)) END;
 NEW.sla_decision_due_at := CASE s
   WHEN 'submitted' THEN public.add_working_days(now(), coalesce(t.sla_submitted, 5) + coalesce(t.sla_in_review, 10))
   ELSE NEW.sla_due_at END;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.technology_requests_sla_freeze() FROM PUBLIC, anon, authenticated;

-- "zz" sorts after the other BEFORE triggers so the stage is read from the final row.
DROP TRIGGER IF EXISTS technology_requests_zz_sla_freeze ON public.technology_requests;
CREATE TRIGGER technology_requests_zz_sla_freeze BEFORE INSERT OR UPDATE ON public.technology_requests
 FOR EACH ROW EXECUTE FUNCTION public.technology_requests_sla_freeze();

-- Storage buckets (private) used for request attachments and the uploaded logo.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types) VALUES
 ('request-attachments', 'request-attachments', false, 10485760, ARRAY['application/pdf','image/png','image/jpeg','image/webp','image/gif','text/plain','text/csv','application/vnd.ms-excel','application/csv','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','application/vnd.openxmlformats-officedocument.presentationml.presentation']),
 ('branding', 'branding', false, 1048576, ARRAY['image/png','image/jpeg','image/webp'])
ON CONFLICT (id) DO NOTHING;
