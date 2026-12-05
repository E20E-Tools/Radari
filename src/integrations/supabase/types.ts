export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      admin_account_action_requests: {
        Row: {
          action: string
          created_at: string
          decided_at: string | null
          decided_by: string | null
          expires_at: string
          id: string
          new_role: Database["public"]["Enums"]["app_role"] | null
          requested_by: string
          status: string
          target_user: string
        }
        ComputedFields: never
        Insert: {
          action: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          expires_at?: string
          id?: string
          new_role?: Database["public"]["Enums"]["app_role"] | null
          requested_by: string
          status?: string
          target_user: string
        }
        Update: {
          action?: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          expires_at?: string
          id?: string
          new_role?: Database["public"]["Enums"]["app_role"] | null
          requested_by?: string
          status?: string
          target_user?: string
        }
        Relationships: []
      }
      admin_activity: {
        Row: {
          action: string
          created_at: string
          details: string | null
          email: string | null
          id: string
          outcome: string
          request_id: string | null
          source: string
          target: string | null
          trusted: boolean
          tx_id: number | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          created_at?: string
          details?: string | null
          email?: string | null
          id?: string
          outcome?: string
          request_id?: string | null
          source?: string
          target?: string | null
          trusted?: boolean
          tx_id?: number | null
          user_id?: string | null
        }
        Update: {
          action?: string
          created_at?: string
          details?: string | null
          email?: string | null
          id?: string
          outcome?: string
          request_id?: string | null
          source?: string
          target?: string | null
          trusted?: boolean
          tx_id?: number | null
          user_id?: string | null
        }
        Relationships: []
      }
      admin_bootstrap: {
        Row: {
          id: number
          performed_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          id?: number
          performed_at?: string
          user_id: string
        }
        Update: {
          id?: number
          performed_at?: string
          user_id?: string
        }
        Relationships: []
      }
      admin_change_reviews: {
        Row: {
          activity_id: string
          created_at: string
          note: string | null
          reviewer: string
          verdict: string
        }
        ComputedFields: never
        Insert: {
          activity_id: string
          created_at?: string
          note?: string | null
          reviewer: string
          verdict: string
        }
        Update: {
          activity_id?: string
          created_at?: string
          note?: string | null
          reviewer?: string
          verdict?: string
        }
        Relationships: []
      }
      admin_credential_requests: {
        Row: {
          action: string
          created_at: string
          decided_at: string | null
          decided_by: string | null
          expires_at: string
          id: string
          new_email: string | null
          requested_by: string
          status: string
          target_user: string
        }
        ComputedFields: never
        Insert: {
          action: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          expires_at?: string
          id?: string
          new_email?: string | null
          requested_by: string
          status?: string
          target_user: string
        }
        Update: {
          action?: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          expires_at?: string
          id?: string
          new_email?: string | null
          requested_by?: string
          status?: string
          target_user?: string
        }
        Relationships: []
      }
      admin_identity_executions: {
        Row: {
          actor: string
          attempts: number
          completed_at: string | null
          dispatched_at: string | null
          failure_code: string | null
          kind: string
          reconciliation_hold: boolean
          request_id: string
          started_at: string
          state: string
          target_user: string
          token: string
        }
        ComputedFields: never
        Insert: {
          actor: string
          attempts?: number
          completed_at?: string | null
          dispatched_at?: string | null
          failure_code?: string | null
          kind: string
          reconciliation_hold?: boolean
          request_id: string
          started_at?: string
          state?: string
          target_user: string
          token?: string
        }
        Update: {
          actor?: string
          attempts?: number
          completed_at?: string | null
          dispatched_at?: string | null
          failure_code?: string | null
          kind?: string
          reconciliation_hold?: boolean
          request_id?: string
          started_at?: string
          state?: string
          target_user?: string
          token?: string
        }
        Relationships: []
      }
      admin_identity_reconciliations: {
        Row: {
          created_at: string
          evidence_ref: string
          execution_token: string
          id: string
          operator_id: string
          request_id: string
          resolution: string
          reviewer_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          evidence_ref: string
          execution_token: string
          id?: string
          operator_id: string
          request_id: string
          resolution: string
          reviewer_id: string
        }
        Update: {
          created_at?: string
          evidence_ref?: string
          execution_token?: string
          id?: string
          operator_id?: string
          request_id?: string
          resolution?: string
          reviewer_id?: string
        }
        Relationships: []
      }
      admin_identity_rollout: {
        Row: {
          execution_enabled: boolean
          id: boolean
        }
        ComputedFields: never
        Insert: {
          execution_enabled?: boolean
          id?: boolean
        }
        Update: {
          execution_enabled?: boolean
          id?: boolean
        }
        Relationships: []
      }
      adopt_clearances: {
        Row: {
          approved_at: string
          approved_by: string
          id: string
          item_id: string | null
          note: string
          request_id: string | null
          used_at: string | null
          used_by: string | null
        }
        ComputedFields: never
        Insert: {
          approved_at?: string
          approved_by: string
          id?: string
          item_id?: string | null
          note?: string
          request_id?: string | null
          used_at?: string | null
          used_by?: string | null
        }
        Update: {
          approved_at?: string
          approved_by?: string
          id?: string
          item_id?: string | null
          note?: string
          request_id?: string | null
          used_at?: string | null
          used_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "adopt_clearances_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "technology_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      adopt_security_reviews: {
        Row: {
          id: string
          item_id: string
          note: string
          outcome: string
          reviewed_at: string
          reviewed_by: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          item_id: string
          note: string
          outcome: string
          reviewed_at?: string
          reviewed_by: string
        }
        Update: {
          id?: string
          item_id?: string
          note?: string
          outcome?: string
          reviewed_at?: string
          reviewed_by?: string
        }
        Relationships: [
          {
            foreignKeyName: "adopt_security_reviews_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "radar_items"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_account_blocks: {
        Row: {
          blocked_until: string
          reason: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          blocked_until: string
          reason: string
          updated_at?: string
          user_id: string
        }
        Update: {
          blocked_until?: string
          reason?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      ai_block_history: {
        Row: {
          blocked_at: string
          expires_at: string
          id: string
          reason: string
          released_at: string | null
          released_by: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          blocked_at?: string
          expires_at: string
          id?: string
          reason: string
          released_at?: string | null
          released_by?: string | null
          user_id: string
        }
        Update: {
          blocked_at?: string
          expires_at?: string
          id?: string
          reason?: string
          released_at?: string | null
          released_by?: string | null
          user_id?: string
        }
        Relationships: []
      }
      ai_dashboard_panel_pins: {
        Row: {
          panel_id: string
          pinned: boolean
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          panel_id: string
          pinned: boolean
          updated_at?: string
          user_id?: string
        }
        Update: {
          panel_id?: string
          pinned?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_dashboard_panel_pins_panel_id_fkey"
            columns: ["panel_id"]
            isOneToOne: false
            referencedRelation: "ai_dashboard_panels"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_dashboard_panels: {
        Row: {
          created_at: string
          id: string
          owner_id: string
          pinned: boolean
          position: number
          shared: boolean
          spec: NonNullable<Json>
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          owner_id?: string
          pinned?: boolean
          position?: number
          shared?: boolean
          spec: NonNullable<Json>
          title: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          owner_id?: string
          pinned?: boolean
          position?: number
          shared?: boolean
          spec?: NonNullable<Json>
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      ai_provider_settings: {
        Row: {
          api_key: string
          base_url: string
          id: number
          key_base_url: string
          key_last4: string
          key_updated_at: string | null
          model: string
          speed: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          api_key?: string
          base_url?: string
          id?: number
          key_base_url?: string
          key_last4?: string
          key_updated_at?: string | null
          model?: string
          speed?: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          api_key?: string
          base_url?: string
          id?: number
          key_base_url?: string
          key_last4?: string
          key_updated_at?: string | null
          model?: string
          speed?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      ai_security_events: {
        Row: {
          code: string
          confidence: string
          id: string
          occurred_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          code: string
          confidence?: string
          id?: string
          occurred_at?: string
          user_id: string
        }
        Update: {
          code?: string
          confidence?: string
          id?: string
          occurred_at?: string
          user_id?: string
        }
        Relationships: []
      }
      ai_suggestion_requests: {
        Row: {
          created_at: string
          created_by: string
          item_key: string
          request_id: string
          suggestion_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by: string
          item_key: string
          request_id: string
          suggestion_id: string
        }
        Update: {
          created_at?: string
          created_by?: string
          item_key?: string
          request_id?: string
          suggestion_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_suggestion_requests_suggestion_id_fkey"
            columns: ["suggestion_id"]
            isOneToOne: false
            referencedRelation: "ai_suggestions"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_suggestions: {
        Row: {
          content: NonNullable<Json>
          created_at: string
          created_by: string
          id: string
          item_id: string | null
          item_status: NonNullable<Json>
          kind: string
          lang: string
          model: string
          period: string | null
          prompt_version: string
          provider_host: string
          review_note: string
          reviewed_at: string | null
          reviewed_by: string | null
          scheduled: boolean
          status: string
        }
        ComputedFields: never
        Insert: {
          content: NonNullable<Json>
          created_at?: string
          created_by: string
          id?: string
          item_id?: string | null
          item_status?: NonNullable<Json>
          kind: string
          lang?: string
          model: string
          period?: string | null
          prompt_version: string
          provider_host: string
          review_note?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          scheduled?: boolean
          status?: string
        }
        Update: {
          content?: NonNullable<Json>
          created_at?: string
          created_by?: string
          id?: string
          item_id?: string | null
          item_status?: NonNullable<Json>
          kind?: string
          lang?: string
          model?: string
          period?: string | null
          prompt_version?: string
          provider_host?: string
          review_note?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          scheduled?: boolean
          status?: string
        }
        Relationships: []
      }
      ai_trends_requests: {
        Row: {
          created_at: string
          request_key: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          request_key: string
        }
        Update: {
          created_at?: string
          request_key?: string
        }
        Relationships: []
      }
      ai_trends_state: {
        Row: {
          id: number
          last_request: string | null
          lease_token: string | null
          lease_until: string | null
          model: string | null
          paused: string | null
          period: string | null
          previous_period: string | null
          previous_report: Json | null
          provider_host: string | null
          report: Json | null
          updated_at: string | null
          weekly_enabled: boolean
        }
        ComputedFields: never
        Insert: {
          id: number
          last_request?: string | null
          lease_token?: string | null
          lease_until?: string | null
          model?: string | null
          paused?: string | null
          period?: string | null
          previous_period?: string | null
          previous_report?: Json | null
          provider_host?: string | null
          report?: Json | null
          updated_at?: string | null
          weekly_enabled?: boolean
        }
        Update: {
          id?: number
          last_request?: string | null
          lease_token?: string | null
          lease_until?: string | null
          model?: string | null
          paused?: string | null
          period?: string | null
          previous_period?: string | null
          previous_report?: Json | null
          provider_host?: string | null
          report?: Json | null
          updated_at?: string | null
          weekly_enabled?: boolean
        }
        Relationships: []
      }
      ai_usage: {
        Row: {
          call_count: number | null
          error_code: string | null
          finished_at: string | null
          id: string
          input_chars: number
          kind: string
          latency_ms: number | null
          model: string | null
          output_chars: number | null
          provider: string | null
          provider_request_ids: string[]
          request_key: string
          started_at: string
          status: string
          tokens_estimated: boolean
          tokens_in: number | null
          tokens_out: number | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          call_count?: number | null
          error_code?: string | null
          finished_at?: string | null
          id?: string
          input_chars?: number
          kind: string
          latency_ms?: number | null
          model?: string | null
          output_chars?: number | null
          provider?: string | null
          provider_request_ids?: string[]
          request_key: string
          started_at?: string
          status?: string
          tokens_estimated?: boolean
          tokens_in?: number | null
          tokens_out?: number | null
          user_id: string
        }
        Update: {
          call_count?: number | null
          error_code?: string | null
          finished_at?: string | null
          id?: string
          input_chars?: number
          kind?: string
          latency_ms?: number | null
          model?: string | null
          output_chars?: number | null
          provider?: string | null
          provider_request_ids?: string[]
          request_key?: string
          started_at?: string
          status?: string
          tokens_estimated?: boolean
          tokens_in?: number | null
          tokens_out?: number | null
          user_id?: string
        }
        Relationships: []
      }
      ai_user_limits: {
        Row: {
          daily_requests: number
          id: boolean
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          daily_requests?: number
          id?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          daily_requests?: number
          id?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      api_keys: {
        Row: {
          created_at: string
          created_by: string
          expires_at: string | null
          id: string
          key_hash: string
          last_used_at: string | null
          name: string
          prefix: string
          revoked_at: string | null
          scopes: string[]
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by: string
          expires_at?: string | null
          id?: string
          key_hash: string
          last_used_at?: string | null
          name: string
          prefix: string
          revoked_at?: string | null
          scopes: string[]
        }
        Update: {
          created_at?: string
          created_by?: string
          expires_at?: string | null
          id?: string
          key_hash?: string
          last_used_at?: string | null
          name?: string
          prefix?: string
          revoked_at?: string | null
          scopes?: string[]
        }
        Relationships: []
      }
      api_rate_limits: {
        Row: {
          client_hash: string
          endpoint: string
          limited_count: number
          request_count: number
          window_start: string
        }
        ComputedFields: never
        Insert: {
          client_hash: string
          endpoint: string
          limited_count?: number
          request_count?: number
          window_start: string
        }
        Update: {
          client_hash?: string
          endpoint?: string
          limited_count?: number
          request_count?: number
          window_start?: string
        }
        Relationships: []
      }
      architecture_snapshots: {
        Row: {
          created_at: string
          created_by: string | null
          data: NonNullable<Json>
          deployment_id: string
          id: string
          source: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          data: NonNullable<Json>
          deployment_id: string
          id?: string
          source: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          data?: NonNullable<Json>
          deployment_id?: string
          id?: string
          source?: string
        }
        Relationships: []
      }
      assessment_criteria: {
        Row: {
          active: boolean
          key: string
          name_ar: string
          name_en: string
          sort: number
          weight: number
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          key: string
          name_ar: string
          name_en: string
          sort?: number
          weight: number
        }
        Update: {
          active?: boolean
          key?: string
          name_ar?: string
          name_en?: string
          sort?: number
          weight?: number
        }
        Relationships: []
      }
      assistant_logs: {
        Row: {
          created_at: string
          id: string
          latency_ms: number | null
          model: string | null
          ok: boolean
          question: string | null
          rating: number | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          latency_ms?: number | null
          model?: string | null
          ok?: boolean
          question?: string | null
          rating?: number | null
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          latency_ms?: number | null
          model?: string | null
          ok?: boolean
          question?: string | null
          rating?: number | null
          user_id?: string
        }
        Relationships: []
      }
      demo_snapshots: {
        Row: {
          created_at: string
          created_by: string | null
          data: NonNullable<Json>
          id: string
          item_count: number
          note: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          data: NonNullable<Json>
          id?: string
          item_count?: number
          note?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          data?: NonNullable<Json>
          id?: string
          item_count?: number
          note?: string
        }
        Relationships: []
      }
      dependency_advisories: {
        Row: {
          advisory_id: string
          exposure: string
          fingerprint: string
          first_seen_at: string
          last_report_id: number | null
          last_seen_at: string
          notified_at: string | null
          package: string
          patched_version: string | null
          severity: string
          version: string
        }
        ComputedFields: never
        Insert: {
          advisory_id: string
          exposure: string
          fingerprint: string
          first_seen_at?: string
          last_report_id?: number | null
          last_seen_at?: string
          notified_at?: string | null
          package: string
          patched_version?: string | null
          severity: string
          version: string
        }
        Update: {
          advisory_id?: string
          exposure?: string
          fingerprint?: string
          first_seen_at?: string
          last_report_id?: number | null
          last_seen_at?: string
          notified_at?: string | null
          package?: string
          patched_version?: string | null
          severity?: string
          version?: string
        }
        Relationships: [
          {
            foreignKeyName: "dependency_advisories_last_report_id_fkey"
            columns: ["last_report_id"]
            isOneToOne: false
            referencedRelation: "dependency_scan_reports"
            referencedColumns: ["id"]
          },
        ]
      }
      dependency_ingest_nonces: {
        Row: {
          nonce: string
          received_at: string
        }
        ComputedFields: never
        Insert: {
          nonce: string
          received_at?: string
        }
        Update: {
          nonce?: string
          received_at?: string
        }
        Relationships: []
      }
      dependency_monitor_settings: {
        Row: {
          id: boolean
          notices_enabled: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          id?: boolean
          notices_enabled?: boolean
          updated_at?: string
        }
        Update: {
          id?: boolean
          notices_enabled?: boolean
          updated_at?: string
        }
        Relationships: []
      }
      dependency_scan_reports: {
        Row: {
          counts: NonNullable<Json>
          event: string
          head_sha: string
          id: number
          incomplete_reasons: string[]
          received_at: string
          repository: string
          run_attempt: number
          run_id: number
          scan_status: string
          workflow: string
        }
        ComputedFields: never
        Insert: {
          counts?: NonNullable<Json>
          event: string
          head_sha: string
          id?: never
          incomplete_reasons?: string[]
          received_at?: string
          repository: string
          run_attempt: number
          run_id: number
          scan_status: string
          workflow: string
        }
        Update: {
          counts?: NonNullable<Json>
          event?: string
          head_sha?: string
          id?: never
          incomplete_reasons?: string[]
          received_at?: string
          repository?: string
          run_attempt?: number
          run_id?: number
          scan_status?: string
          workflow?: string
        }
        Relationships: []
      }
      digest_email_sends: {
        Row: {
          code: string
          sent_at: string
          user_id: string
          week: string
        }
        ComputedFields: never
        Insert: {
          code: string
          sent_at?: string
          user_id: string
          week: string
        }
        Update: {
          code?: string
          sent_at?: string
          user_id?: string
          week?: string
        }
        Relationships: []
      }
      editor_quadrants: {
        Row: {
          granted_at: string
          granted_by: string | null
          quadrant: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          granted_at?: string
          granted_by?: string | null
          quadrant: string
          user_id: string
        }
        Update: {
          granted_at?: string
          granted_by?: string | null
          quadrant?: string
          user_id?: string
        }
        Relationships: []
      }
      email_topics: {
        Row: {
          enabled: boolean
          key: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          enabled?: boolean
          key: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          enabled?: boolean
          key?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      evaluation_reminder_email_sends: {
        Row: {
          claimed_at: string
          code: string
          month: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          claimed_at?: string
          code?: string
          month: string
          user_id: string
        }
        Update: {
          claimed_at?: string
          code?: string
          month?: string
          user_id?: string
        }
        Relationships: []
      }
      evaluation_reminder_runs: {
        Row: {
          month: string
          ran_at: string
          result: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          month: string
          ran_at?: string
          result?: NonNullable<Json>
        }
        Update: {
          month?: string
          ran_at?: string
          result?: NonNullable<Json>
        }
        Relationships: []
      }
      evaluation_reminder_settings: {
        Row: {
          delivery_released: boolean
          id: boolean
          stale_days: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          delivery_released?: boolean
          id?: boolean
          stale_days?: number
          updated_at?: string
        }
        Update: {
          delivery_released?: boolean
          id?: boolean
          stale_days?: number
          updated_at?: string
        }
        Relationships: []
      }
      exit_plan_events: {
        Row: {
          actor: string | null
          created_at: string
          detail: NonNullable<Json>
          id: number
          item_id: string
          kind: string
          plan_id: string
          reason: string
        }
        ComputedFields: never
        Insert: {
          actor?: string | null
          created_at?: string
          detail?: NonNullable<Json>
          id?: never
          item_id: string
          kind: string
          plan_id: string
          reason?: string
        }
        Update: {
          actor?: string | null
          created_at?: string
          detail?: NonNullable<Json>
          id?: never
          item_id?: string
          kind?: string
          plan_id?: string
          reason?: string
        }
        Relationships: []
      }
      exit_plan_reminder_runs: {
        Row: {
          ran_at: string
          result: NonNullable<Json>
          week: string
        }
        ComputedFields: never
        Insert: {
          ran_at?: string
          result?: NonNullable<Json>
          week: string
        }
        Update: {
          ran_at?: string
          result?: NonNullable<Json>
          week?: string
        }
        Relationships: []
      }
      exit_plan_steps: {
        Row: {
          created_at: string
          done_at: string | null
          done_by: string | null
          due_date: string | null
          id: string
          plan_id: string
          position: number
          title: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          done_at?: string | null
          done_by?: string | null
          due_date?: string | null
          id?: string
          plan_id: string
          position?: number
          title: string
        }
        Update: {
          created_at?: string
          done_at?: string | null
          done_by?: string | null
          due_date?: string | null
          id?: string
          plan_id?: string
          position?: number
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "exit_plan_steps_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "exit_plans"
            referencedColumns: ["id"]
          },
        ]
      }
      exit_plans: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          item_id: string
          note: string
          owner_user_id: string | null
          replacement_id: string | null
          revision: number
          status: string
          target_date: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          item_id: string
          note?: string
          owner_user_id?: string | null
          replacement_id?: string | null
          revision?: number
          status?: string
          target_date?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          item_id?: string
          note?: string
          owner_user_id?: string | null
          replacement_id?: string | null
          revision?: number
          status?: string
          target_date?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      external_references: {
        Row: {
          approved_by: string | null
          created_at: string
          created_by: string | null
          external_id: string
          id: string
          item_id: string
          kind: string
          provider: string
          source: string
          status: string
          title: string
          url: string
        }
        ComputedFields: never
        Insert: {
          approved_by?: string | null
          created_at?: string
          created_by?: string | null
          external_id?: string
          id?: string
          item_id: string
          kind: string
          provider: string
          source?: string
          status?: string
          title?: string
          url: string
        }
        Update: {
          approved_by?: string | null
          created_at?: string
          created_by?: string | null
          external_id?: string
          id?: string
          item_id?: string
          kind?: string
          provider?: string
          source?: string
          status?: string
          title?: string
          url?: string
        }
        Relationships: [
          {
            foreignKeyName: "external_references_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "radar_items"
            referencedColumns: ["id"]
          },
        ]
      }
      feature_flag_events: {
        Row: {
          actor: string
          created_at: string
          id: number
          key: string
          new_audience: string
          new_enabled: boolean
          old_audience: string
          old_enabled: boolean
          reason: string
        }
        ComputedFields: never
        Insert: {
          actor: string
          created_at?: string
          id?: never
          key: string
          new_audience: string
          new_enabled: boolean
          old_audience: string
          old_enabled: boolean
          reason: string
        }
        Update: {
          actor?: string
          created_at?: string
          id?: never
          key?: string
          new_audience?: string
          new_enabled?: boolean
          old_audience?: string
          old_enabled?: boolean
          reason?: string
        }
        Relationships: [
          {
            foreignKeyName: "feature_flag_events_key_fkey"
            columns: ["key"]
            isOneToOne: false
            referencedRelation: "feature_registry"
            referencedColumns: ["key"]
          },
          {
            foreignKeyName: "feature_flag_events_key_fkey"
            columns: ["key"]
            isOneToOne: false
            referencedRelation: "feature_registry_defaults"
            referencedColumns: ["key"]
          },
        ]
      }
      feature_flags: {
        Row: {
          audience: string
          enabled: boolean
          key: string
          reason: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          audience?: string
          enabled: boolean
          key: string
          reason?: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          audience?: string
          enabled?: boolean
          key?: string
          reason?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "feature_flags_key_fkey"
            columns: ["key"]
            isOneToOne: true
            referencedRelation: "feature_registry"
            referencedColumns: ["key"]
          },
          {
            foreignKeyName: "feature_flags_key_fkey"
            columns: ["key"]
            isOneToOne: true
            referencedRelation: "feature_registry_defaults"
            referencedColumns: ["key"]
          },
        ]
      }
      feature_registry: {
        Row: {
          core: boolean
          default_on: boolean
          depends_on: string[]
          depends_on_any: string[]
          key: string
        }
        ComputedFields: never
        Insert: {
          core?: boolean
          default_on?: boolean
          depends_on?: string[]
          depends_on_any?: string[]
          key: string
        }
        Update: {
          core?: boolean
          default_on?: boolean
          depends_on?: string[]
          depends_on_any?: string[]
          key?: string
        }
        Relationships: []
      }
      gov_actions: {
        Row: {
          created_at: string
          created_by: string | null
          decision_id: string | null
          done_at: string | null
          due_on: string | null
          id: string
          item_id: string | null
          owner_member: string | null
          owner_user: string | null
          progress: number
          status: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          decision_id?: string | null
          done_at?: string | null
          due_on?: string | null
          id?: string
          item_id?: string | null
          owner_member?: string | null
          owner_user?: string | null
          progress?: number
          status?: string
          title: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          decision_id?: string | null
          done_at?: string | null
          due_on?: string | null
          id?: string
          item_id?: string | null
          owner_member?: string | null
          owner_user?: string | null
          progress?: number
          status?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "gov_actions_decision_id_fkey"
            columns: ["decision_id"]
            isOneToOne: false
            referencedRelation: "gov_decisions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "gov_actions_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "gov_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "gov_actions_owner_member_fkey"
            columns: ["owner_member"]
            isOneToOne: false
            referencedRelation: "gov_members"
            referencedColumns: ["id"]
          },
        ]
      }
      gov_attendance: {
        Row: {
          meeting_id: string
          member_id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          meeting_id: string
          member_id: string
          status: string
        }
        Update: {
          meeting_id?: string
          member_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "gov_attendance_meeting_id_fkey"
            columns: ["meeting_id"]
            isOneToOne: false
            referencedRelation: "gov_meetings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "gov_attendance_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "gov_members"
            referencedColumns: ["id"]
          },
        ]
      }
      gov_circulations: {
        Row: {
          closed_at: string | null
          closes_at: string
          item_id: string
          opened_at: string
          opened_by: string | null
        }
        ComputedFields: never
        Insert: {
          closed_at?: string | null
          closes_at: string
          item_id: string
          opened_at?: string
          opened_by?: string | null
        }
        Update: {
          closed_at?: string | null
          closes_at?: string
          item_id?: string
          opened_at?: string
          opened_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "gov_circulations_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: true
            referencedRelation: "gov_items"
            referencedColumns: ["id"]
          },
        ]
      }
      gov_decisions: {
        Row: {
          applied_at: string | null
          applied_by: string | null
          channel: string
          condition_expires: string | null
          conditions: string
          consequences: string
          context: string
          decided_at: string
          decided_by: string | null
          decision: string
          id: string
          impact_note: string
          impact_recorded_at: string | null
          impact_status: string | null
          is_public: boolean
          item_id: string
          meeting_id: string | null
          options: string
          outcome: string
          quorum_required: number | null
          review_on: string | null
          votes_abstain: number
          votes_against: number
          votes_for: number
        }
        ComputedFields: never
        Insert: {
          applied_at?: string | null
          applied_by?: string | null
          channel: string
          condition_expires?: string | null
          conditions?: string
          consequences?: string
          context?: string
          decided_at?: string
          decided_by?: string | null
          decision: string
          id?: string
          impact_note?: string
          impact_recorded_at?: string | null
          impact_status?: string | null
          is_public?: boolean
          item_id: string
          meeting_id?: string | null
          options?: string
          outcome: string
          quorum_required?: number | null
          review_on?: string | null
          votes_abstain?: number
          votes_against?: number
          votes_for?: number
        }
        Update: {
          applied_at?: string | null
          applied_by?: string | null
          channel?: string
          condition_expires?: string | null
          conditions?: string
          consequences?: string
          context?: string
          decided_at?: string
          decided_by?: string | null
          decision?: string
          id?: string
          impact_note?: string
          impact_recorded_at?: string | null
          impact_status?: string | null
          is_public?: boolean
          item_id?: string
          meeting_id?: string | null
          options?: string
          outcome?: string
          quorum_required?: number | null
          review_on?: string | null
          votes_abstain?: number
          votes_against?: number
          votes_for?: number
        }
        Relationships: [
          {
            foreignKeyName: "gov_decisions_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "gov_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "gov_decisions_meeting_id_fkey"
            columns: ["meeting_id"]
            isOneToOne: false
            referencedRelation: "gov_meetings"
            referencedColumns: ["id"]
          },
        ]
      }
      gov_exceptions: {
        Row: {
          created_at: string
          created_by: string | null
          decision_id: string | null
          expires_on: string
          granted_on: string
          id: string
          rationale: string
          standard: string
          status: string
          technology_id: string | null
          title: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          decision_id?: string | null
          expires_on: string
          granted_on?: string
          id?: string
          rationale?: string
          standard?: string
          status?: string
          technology_id?: string | null
          title: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          decision_id?: string | null
          expires_on?: string
          granted_on?: string
          id?: string
          rationale?: string
          standard?: string
          status?: string
          technology_id?: string | null
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "gov_exceptions_decision_id_fkey"
            columns: ["decision_id"]
            isOneToOne: false
            referencedRelation: "gov_decisions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "gov_exceptions_technology_id_fkey"
            columns: ["technology_id"]
            isOneToOne: false
            referencedRelation: "radar_items"
            referencedColumns: ["id"]
          },
        ]
      }
      gov_items: {
        Row: {
          agenda_order: number
          ai_summary: string
          created_by: string | null
          decided_at: string | null
          due_at: string
          fast_track: boolean
          id: string
          kind: string
          meeting_id: string | null
          presenter_member: string | null
          proposed_ring: string | null
          ref: number
          request_id: string | null
          requested_by: string | null
          requirements: NonNullable<Json>
          risk: string
          status: string
          submitted_at: string
          summary: string
          technology_id: string | null
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          agenda_order?: number
          ai_summary?: string
          created_by?: string | null
          decided_at?: string | null
          due_at: string
          fast_track?: boolean
          id?: string
          kind?: string
          meeting_id?: string | null
          presenter_member?: string | null
          proposed_ring?: string | null
          ref?: never
          request_id?: string | null
          requested_by?: string | null
          requirements?: NonNullable<Json>
          risk?: string
          status?: string
          submitted_at?: string
          summary?: string
          technology_id?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          agenda_order?: number
          ai_summary?: string
          created_by?: string | null
          decided_at?: string | null
          due_at?: string
          fast_track?: boolean
          id?: string
          kind?: string
          meeting_id?: string | null
          presenter_member?: string | null
          proposed_ring?: string | null
          ref?: never
          request_id?: string | null
          requested_by?: string | null
          requirements?: NonNullable<Json>
          risk?: string
          status?: string
          submitted_at?: string
          summary?: string
          technology_id?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "gov_items_meeting_id_fkey"
            columns: ["meeting_id"]
            isOneToOne: false
            referencedRelation: "gov_meetings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "gov_items_presenter_member_fkey"
            columns: ["presenter_member"]
            isOneToOne: false
            referencedRelation: "gov_members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "gov_items_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "technology_requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "gov_items_technology_id_fkey"
            columns: ["technology_id"]
            isOneToOne: false
            referencedRelation: "radar_items"
            referencedColumns: ["id"]
          },
        ]
      }
      gov_meetings: {
        Row: {
          closed_at: string | null
          created_at: string
          created_by: string | null
          id: string
          location: string
          opened_at: string | null
          quorum_required: number | null
          scheduled_at: string
          stage: string
          title: string
        }
        ComputedFields: never
        Insert: {
          closed_at?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          location?: string
          opened_at?: string | null
          quorum_required?: number | null
          scheduled_at: string
          stage?: string
          title: string
        }
        Update: {
          closed_at?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          location?: string
          opened_at?: string | null
          quorum_required?: number | null
          scheduled_at?: string
          stage?: string
          title?: string
        }
        Relationships: []
      }
      gov_members: {
        Row: {
          active: boolean
          created_at: string
          id: string
          is_manager: boolean
          name: string
          role: string
          term_end: string | null
          term_start: string | null
          title: string
          user_id: string | null
          gov_is_voter: boolean | null
        }
        ComputedFields: "gov_is_voter"
        Insert: {
          active?: boolean
          created_at?: string
          id?: string
          is_manager?: boolean
          name: string
          role?: string
          term_end?: string | null
          term_start?: string | null
          title?: string
          user_id?: string | null
        }
        Update: {
          active?: boolean
          created_at?: string
          id?: string
          is_manager?: boolean
          name?: string
          role?: string
          term_end?: string | null
          term_start?: string | null
          title?: string
          user_id?: string | null
        }
        Relationships: []
      }
      gov_minutes: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          body: string
          meeting_id: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          body?: string
          meeting_id: string
          status?: string
          updated_at?: string
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          body?: string
          meeting_id?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "gov_minutes_meeting_id_fkey"
            columns: ["meeting_id"]
            isOneToOne: true
            referencedRelation: "gov_meetings"
            referencedColumns: ["id"]
          },
        ]
      }
      gov_recusals: {
        Row: {
          created_at: string
          item_id: string
          member_id: string
          note: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          item_id: string
          member_id: string
          note?: string
        }
        Update: {
          created_at?: string
          item_id?: string
          member_id?: string
          note?: string
        }
        Relationships: [
          {
            foreignKeyName: "gov_recusals_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "gov_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "gov_recusals_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "gov_members"
            referencedColumns: ["id"]
          },
        ]
      }
      gov_settings: {
        Row: {
          circulation_days: number
          decision_sla_days: number
          id: boolean
          majority_rule: string
          notices_released: boolean
          quorum_fixed: number
          quorum_mode: string
          requirements: NonNullable<Json>
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          circulation_days?: number
          decision_sla_days?: number
          id?: boolean
          majority_rule?: string
          notices_released?: boolean
          quorum_fixed?: number
          quorum_mode?: string
          requirements?: NonNullable<Json>
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          circulation_days?: number
          decision_sla_days?: number
          id?: boolean
          majority_rule?: string
          notices_released?: boolean
          quorum_fixed?: number
          quorum_mode?: string
          requirements?: NonNullable<Json>
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      gov_targets: {
        Row: {
          created_at: string
          id: string
          manual_value: number | null
          metric: string
          owner_member: string | null
          period: string
          target: number
          title: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          manual_value?: number | null
          metric: string
          owner_member?: string | null
          period: string
          target: number
          title: string
        }
        Update: {
          created_at?: string
          id?: string
          manual_value?: number | null
          metric?: string
          owner_member?: string | null
          period?: string
          target?: number
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "gov_targets_owner_member_fkey"
            columns: ["owner_member"]
            isOneToOne: false
            referencedRelation: "gov_members"
            referencedColumns: ["id"]
          },
        ]
      }
      gov_votes: {
        Row: {
          cast_at: string
          channel: string
          item_id: string
          member_id: string
          recorded_by: string | null
          vote: string
        }
        ComputedFields: never
        Insert: {
          cast_at?: string
          channel: string
          item_id: string
          member_id: string
          recorded_by?: string | null
          vote: string
        }
        Update: {
          cast_at?: string
          channel?: string
          item_id?: string
          member_id?: string
          recorded_by?: string | null
          vote?: string
        }
        Relationships: [
          {
            foreignKeyName: "gov_votes_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "gov_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "gov_votes_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "gov_members"
            referencedColumns: ["id"]
          },
        ]
      }
      governance_policy: {
        Row: {
          allow_reopen: boolean
          allow_self_approval: boolean
          allow_static_sync_secret: boolean
          financial_default: boolean
          git_sync_mode: string
          id: boolean
          quorum: number
          sla_days: NonNullable<Json>
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          allow_reopen?: boolean
          allow_self_approval?: boolean
          allow_static_sync_secret?: boolean
          financial_default?: boolean
          git_sync_mode?: string
          id?: boolean
          quorum?: number
          sla_days?: NonNullable<Json>
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          allow_reopen?: boolean
          allow_self_approval?: boolean
          allow_static_sync_secret?: boolean
          financial_default?: boolean
          git_sync_mode?: string
          id?: boolean
          quorum?: number
          sla_days?: NonNullable<Json>
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      integration_connectors: {
        Row: {
          config: NonNullable<Json>
          enabled: boolean
          key: string
          last_error: string | null
          last_sync_at: string | null
          last_test_at: string | null
          status: string
          sync_approved: boolean
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          config?: NonNullable<Json>
          enabled?: boolean
          key: string
          last_error?: string | null
          last_sync_at?: string | null
          last_test_at?: string | null
          status?: string
          sync_approved?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          config?: NonNullable<Json>
          enabled?: boolean
          key?: string
          last_error?: string | null
          last_sync_at?: string | null
          last_test_at?: string | null
          status?: string
          sync_approved?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      item_comments: {
        Row: {
          body: string
          created_at: string
          edited_at: string | null
          hidden_by: string | null
          hidden_reason: string | null
          id: string
          item_id: string
          parent_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          edited_at?: string | null
          hidden_by?: string | null
          hidden_reason?: string | null
          id?: string
          item_id: string
          parent_id?: string | null
          user_id: string
        }
        Update: {
          body?: string
          created_at?: string
          edited_at?: string | null
          hidden_by?: string | null
          hidden_reason?: string | null
          id?: string
          item_id?: string
          parent_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "item_comments_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "radar_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "item_comments_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "item_comments"
            referencedColumns: ["id"]
          },
        ]
      }
      lifecycle_licence_notice_queue: {
        Row: {
          event_key: string
          held_at: string
          item_id: string
          licence_from: string
          licence_to: string
          message: string
          outcome: string | null
          settled_at: string | null
        }
        ComputedFields: never
        Insert: {
          event_key: string
          held_at?: string
          item_id: string
          licence_from: string
          licence_to: string
          message: string
          outcome?: string | null
          settled_at?: string | null
        }
        Update: {
          event_key?: string
          held_at?: string
          item_id?: string
          licence_from?: string
          licence_to?: string
          message?: string
          outcome?: string | null
          settled_at?: string | null
        }
        Relationships: []
      }
      lifecycle_state: {
        Row: {
          delivery_released: boolean
          id: number
          last_result: Json | null
          last_run_at: string | null
          lease_token: string | null
          lease_until: string | null
        }
        ComputedFields: never
        Insert: {
          delivery_released?: boolean
          id: number
          last_result?: Json | null
          last_run_at?: string | null
          lease_token?: string | null
          lease_until?: string | null
        }
        Update: {
          delivery_released?: boolean
          id?: number
          last_result?: Json | null
          last_run_at?: string | null
          lease_token?: string | null
          lease_until?: string | null
        }
        Relationships: []
      }
      notification_outbox: {
        Row: {
          attempts: number
          created_at: string
          event_key: string
          id: number
          item_id: string | null
          kind: string
          last_error: string | null
          payload: NonNullable<Json>
          processed_at: string | null
          notify_fanout: number | null
          notify_process: undefined | null
        }
        ComputedFields: "notify_fanout" | "notify_process"
        Insert: {
          attempts?: number
          created_at?: string
          event_key: string
          id?: number
          item_id?: string | null
          kind: string
          last_error?: string | null
          payload?: NonNullable<Json>
          processed_at?: string | null
        }
        Update: {
          attempts?: number
          created_at?: string
          event_key?: string
          id?: number
          item_id?: string | null
          kind?: string
          last_error?: string | null
          payload?: NonNullable<Json>
          processed_at?: string | null
        }
        Relationships: []
      }
      notification_preferences: {
        Row: {
          digest: string
          email_requested: boolean
          instant: boolean
          kinds: string[]
          muted_item_ids: string[]
          request_email: boolean
          unsubscribed_all: boolean
          updated_at: string
          user_id: string
          weekly_digest: boolean
          weekly_digest_email: boolean
        }
        ComputedFields: never
        Insert: {
          digest?: string
          email_requested?: boolean
          instant?: boolean
          kinds?: string[]
          muted_item_ids?: string[]
          request_email?: boolean
          unsubscribed_all?: boolean
          updated_at?: string
          user_id: string
          weekly_digest?: boolean
          weekly_digest_email?: boolean
        }
        Update: {
          digest?: string
          email_requested?: boolean
          instant?: boolean
          kinds?: string[]
          muted_item_ids?: string[]
          request_email?: boolean
          unsubscribed_all?: boolean
          updated_at?: string
          user_id?: string
          weekly_digest?: boolean
          weekly_digest_email?: boolean
        }
        Relationships: []
      }
      notifications: {
        Row: {
          created_at: string
          dedupe_key: string
          delivery: string
          email_status: string
          evaluation_items: NonNullable<Json>
          feedback_items: NonNullable<Json>
          id: number
          item_id: string | null
          kind: string
          outbox_id: number
          read_at: string | null
          request_id: string | null
          title_ar: string
          title_en: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          dedupe_key: string
          delivery?: string
          email_status?: string
          evaluation_items?: NonNullable<Json>
          feedback_items?: NonNullable<Json>
          id?: number
          item_id?: string | null
          kind: string
          outbox_id: number
          read_at?: string | null
          request_id?: string | null
          title_ar: string
          title_en: string
          user_id: string
        }
        Update: {
          created_at?: string
          dedupe_key?: string
          delivery?: string
          email_status?: string
          evaluation_items?: NonNullable<Json>
          feedback_items?: NonNullable<Json>
          id?: number
          item_id?: string | null
          kind?: string
          outbox_id?: number
          read_at?: string | null
          request_id?: string | null
          title_ar?: string
          title_en?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_outbox_id_fkey"
            columns: ["outbox_id"]
            isOneToOne: false
            referencedRelation: "notification_outbox"
            referencedColumns: ["id"]
          },
        ]
      }
      ops_error_daily: {
        Row: {
          day: string
          group_id: string
          n: number
        }
        ComputedFields: never
        Insert: {
          day: string
          group_id: string
          n?: number
        }
        Update: {
          day?: string
          group_id?: string
          n?: number
        }
        Relationships: [
          {
            foreignKeyName: "ops_error_daily_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "ops_error_groups"
            referencedColumns: ["id"]
          },
        ]
      }
      ops_error_groups: {
        Row: {
          app_version: string
          category: string
          environment: string
          fingerprint: string
          first_seen: string
          id: string
          last_request_id: string | null
          last_seen: string
          message: string
          module: string
          occurrences: number
          severity: string
          stack: string
          status: string
          status_at: string | null
          status_by: string | null
          trust: string
        }
        ComputedFields: never
        Insert: {
          app_version?: string
          category: string
          environment: string
          fingerprint: string
          first_seen?: string
          id?: string
          last_request_id?: string | null
          last_seen?: string
          message: string
          module: string
          occurrences?: number
          severity: string
          stack?: string
          status?: string
          status_at?: string | null
          status_by?: string | null
          trust: string
        }
        Update: {
          app_version?: string
          category?: string
          environment?: string
          fingerprint?: string
          first_seen?: string
          id?: string
          last_request_id?: string | null
          last_seen?: string
          message?: string
          module?: string
          occurrences?: number
          severity?: string
          stack?: string
          status?: string
          status_at?: string | null
          status_by?: string | null
          trust?: string
        }
        Relationships: []
      }
      ops_health_checks: {
        Row: {
          checked_at: string
          error_code: string | null
          id: number
          latency_ms: number | null
          service: string
          source: string
          status: string
        }
        ComputedFields: never
        Insert: {
          checked_at?: string
          error_code?: string | null
          id?: never
          latency_ms?: number | null
          service: string
          source: string
          status: string
        }
        Update: {
          checked_at?: string
          error_code?: string | null
          id?: never
          latency_ms?: number | null
          service?: string
          source?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "ops_health_checks_service_fkey"
            columns: ["service"]
            isOneToOne: false
            referencedRelation: "ops_services"
            referencedColumns: ["key"]
          },
        ]
      }
      ops_incidents: {
        Row: {
          ended_at: string | null
          failed_checks: number
          id: string
          last_error_code: string | null
          service: string
          started_at: string
          worst_status: string
        }
        ComputedFields: never
        Insert: {
          ended_at?: string | null
          failed_checks?: number
          id?: string
          last_error_code?: string | null
          service: string
          started_at: string
          worst_status: string
        }
        Update: {
          ended_at?: string | null
          failed_checks?: number
          id?: string
          last_error_code?: string | null
          service?: string
          started_at?: string
          worst_status?: string
        }
        Relationships: [
          {
            foreignKeyName: "ops_incidents_service_fkey"
            columns: ["service"]
            isOneToOne: false
            referencedRelation: "ops_services"
            referencedColumns: ["key"]
          },
        ]
      }
      ops_service_state: {
        Row: {
          consecutive_failures: number
          consecutive_successes: number
          failure_count: number
          last_checked_at: string | null
          last_error_code: string | null
          last_failure_at: string | null
          last_latency_ms: number | null
          last_success_at: string | null
          open_incident: string | null
          service: string
          status: string
        }
        ComputedFields: never
        Insert: {
          consecutive_failures?: number
          consecutive_successes?: number
          failure_count?: number
          last_checked_at?: string | null
          last_error_code?: string | null
          last_failure_at?: string | null
          last_latency_ms?: number | null
          last_success_at?: string | null
          open_incident?: string | null
          service: string
          status?: string
        }
        Update: {
          consecutive_failures?: number
          consecutive_successes?: number
          failure_count?: number
          last_checked_at?: string | null
          last_error_code?: string | null
          last_failure_at?: string | null
          last_latency_ms?: number | null
          last_success_at?: string | null
          open_incident?: string | null
          service?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "ops_service_state_service_fkey"
            columns: ["service"]
            isOneToOne: true
            referencedRelation: "ops_services"
            referencedColumns: ["key"]
          },
        ]
      }
      ops_services: {
        Row: {
          degraded_ms: number
          enabled: boolean
          fail_threshold: number
          interval_seconds: number
          key: string
          label: string
          mode: string
          notify: boolean
          recover_threshold: number
          timeout_ms: number
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          degraded_ms?: number
          enabled?: boolean
          fail_threshold?: number
          interval_seconds?: number
          key: string
          label: string
          mode: string
          notify?: boolean
          recover_threshold?: number
          timeout_ms?: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          degraded_ms?: number
          enabled?: boolean
          fail_threshold?: number
          interval_seconds?: number
          key?: string
          label?: string
          mode?: string
          notify?: boolean
          recover_threshold?: number
          timeout_ms?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      perm_audit: {
        Row: {
          action: string
          actor: string | null
          created_at: string
          details: Json | null
          id: number
          subject_id: string | null
          subject_type: string | null
          target: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor?: string | null
          created_at?: string
          details?: Json | null
          id?: never
          subject_id?: string | null
          subject_type?: string | null
          target?: string | null
        }
        Update: {
          action?: string
          actor?: string | null
          created_at?: string
          details?: Json | null
          id?: never
          subject_id?: string | null
          subject_type?: string | null
          target?: string | null
        }
        Relationships: []
      }
      perm_group_members: {
        Row: {
          added_at: string
          added_by: string | null
          group_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          added_at?: string
          added_by?: string | null
          group_id: string
          user_id: string
        }
        Update: {
          added_at?: string
          added_by?: string | null
          group_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "perm_group_members_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "perm_groups"
            referencedColumns: ["id"]
          },
        ]
      }
      perm_group_quadrants: {
        Row: {
          can_edit: boolean
          can_view: boolean
          group_id: string
          quadrant_id: string
        }
        ComputedFields: never
        Insert: {
          can_edit?: boolean
          can_view?: boolean
          group_id: string
          quadrant_id: string
        }
        Update: {
          can_edit?: boolean
          can_view?: boolean
          group_id?: string
          quadrant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "perm_group_quadrants_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "perm_groups"
            referencedColumns: ["id"]
          },
        ]
      }
      perm_group_technologies: {
        Row: {
          can_edit: boolean
          can_view: boolean
          expires_at: string | null
          group_id: string
          item_id: string
        }
        ComputedFields: never
        Insert: {
          can_edit?: boolean
          can_view?: boolean
          expires_at?: string | null
          group_id: string
          item_id: string
        }
        Update: {
          can_edit?: boolean
          can_view?: boolean
          expires_at?: string | null
          group_id?: string
          item_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "perm_group_technologies_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "perm_groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "perm_group_technologies_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "radar_items"
            referencedColumns: ["id"]
          },
        ]
      }
      perm_groups: {
        Row: {
          auto_created: boolean
          created_at: string
          created_by: string | null
          description: string | null
          grants_cyber_approval: boolean
          id: string
          is_quadrant_group: boolean
          name: string
          quadrant_id: string | null
          renamed_manually: boolean
        }
        ComputedFields: never
        Insert: {
          auto_created?: boolean
          created_at?: string
          created_by?: string | null
          description?: string | null
          grants_cyber_approval?: boolean
          id?: string
          is_quadrant_group?: boolean
          name: string
          quadrant_id?: string | null
          renamed_manually?: boolean
        }
        Update: {
          auto_created?: boolean
          created_at?: string
          created_by?: string | null
          description?: string | null
          grants_cyber_approval?: boolean
          id?: string
          is_quadrant_group?: boolean
          name?: string
          quadrant_id?: string | null
          renamed_manually?: boolean
        }
        Relationships: []
      }
      perm_service_grants: {
        Row: {
          expires_at: string | null
          level: string
          service_key: string
          subject_id: string
          subject_type: string
        }
        ComputedFields: never
        Insert: {
          expires_at?: string | null
          level?: string
          service_key: string
          subject_id: string
          subject_type: string
        }
        Update: {
          expires_at?: string | null
          level?: string
          service_key?: string
          subject_id?: string
          subject_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "perm_service_grants_service_key_fkey"
            columns: ["service_key"]
            isOneToOne: false
            referencedRelation: "perm_services"
            referencedColumns: ["key"]
          },
        ]
      }
      perm_services: {
        Row: {
          key: string
          label_en: string
          section: string
          sort: number
        }
        ComputedFields: never
        Insert: {
          key: string
          label_en: string
          section: string
          sort?: number
        }
        Update: {
          key?: string
          label_en?: string
          section?: string
          sort?: number
        }
        Relationships: []
      }
      perm_user_quadrants: {
        Row: {
          can_edit: boolean
          can_view: boolean
          expires_at: string | null
          quadrant_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          can_edit?: boolean
          can_view?: boolean
          expires_at?: string | null
          quadrant_id: string
          user_id: string
        }
        Update: {
          can_edit?: boolean
          can_view?: boolean
          expires_at?: string | null
          quadrant_id?: string
          user_id?: string
        }
        Relationships: []
      }
      perm_user_technologies: {
        Row: {
          can_edit: boolean
          can_view: boolean
          expires_at: string | null
          item_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          can_edit?: boolean
          can_view?: boolean
          expires_at?: string | null
          item_id: string
          user_id: string
        }
        Update: {
          can_edit?: boolean
          can_view?: boolean
          expires_at?: string | null
          item_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "perm_user_technologies_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "radar_items"
            referencedColumns: ["id"]
          },
        ]
      }
      public_holidays: {
        Row: {
          created_at: string
          created_by: string | null
          day: string
          name: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          day: string
          name: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          day?: string
          name?: string
        }
        Relationships: []
      }
      quarterly_report_schedule: {
        Row: {
          enabled: boolean
          id: boolean
          recipients: string[]
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          enabled?: boolean
          id?: boolean
          recipients?: string[]
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          enabled?: boolean
          id?: boolean
          recipients?: string[]
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      radar_analytics_salt: {
        Row: {
          day: string
          salt: string
        }
        ComputedFields: never
        Insert: {
          day: string
          salt?: string
        }
        Update: {
          day?: string
          salt?: string
        }
        Relationships: []
      }
      radar_change_events: {
        Row: {
          actor: string | null
          after: Json | null
          before: Json | null
          created_at: string
          id: number
          item_id: string
          operation: string
          publication_id: string | null
          reason: string | null
          request_id: string | null
          source: string
        }
        ComputedFields: never
        Insert: {
          actor?: string | null
          after?: Json | null
          before?: Json | null
          created_at?: string
          id?: never
          item_id: string
          operation: string
          publication_id?: string | null
          reason?: string | null
          request_id?: string | null
          source?: string
        }
        Update: {
          actor?: string | null
          after?: Json | null
          before?: Json | null
          created_at?: string
          id?: never
          item_id?: string
          operation?: string
          publication_id?: string | null
          reason?: string | null
          request_id?: string | null
          source?: string
        }
        Relationships: []
      }
      radar_config: {
        Row: {
          key: string
          updated_at: string
          value: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          key: string
          updated_at?: string
          value: NonNullable<Json>
        }
        Update: {
          key?: string
          updated_at?: string
          value?: NonNullable<Json>
        }
        Relationships: []
      }
      radar_current_publication: {
        Row: {
          id: number
          publication_id: string
          reason: string | null
          switched_at: string
          switched_by: string | null
        }
        ComputedFields: never
        Insert: {
          id?: number
          publication_id: string
          reason?: string | null
          switched_at?: string
          switched_by?: string | null
        }
        Update: {
          id?: number
          publication_id?: string
          reason?: string | null
          switched_at?: string
          switched_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "radar_current_publication_publication_id_fkey"
            columns: ["publication_id"]
            isOneToOne: false
            referencedRelation: "radar_publications"
            referencedColumns: ["id"]
          },
        ]
      }
      radar_event_daily: {
        Row: {
          day: string
          duplicates: number
          estimated: boolean
          rejected: number
          searches: number
          tech_views: number
          throttled: number
          unique_visitors: number
          views: number
        }
        ComputedFields: never
        Insert: {
          day: string
          duplicates?: number
          estimated?: boolean
          rejected?: number
          searches?: number
          tech_views?: number
          throttled?: number
          unique_visitors?: number
          views?: number
        }
        Update: {
          day?: string
          duplicates?: number
          estimated?: boolean
          rejected?: number
          searches?: number
          tech_views?: number
          throttled?: number
          unique_visitors?: number
          views?: number
        }
        Relationships: []
      }
      radar_event_hourly: {
        Row: {
          hour: string
          searches: number
          tech_views: number
          views: number
        }
        ComputedFields: never
        Insert: {
          hour: string
          searches?: number
          tech_views?: number
          views?: number
        }
        Update: {
          hour?: string
          searches?: number
          tech_views?: number
          views?: number
        }
        Relationships: []
      }
      radar_event_limits: {
        Row: {
          fingerprint: string
          hits: number
          window_start: string
        }
        ComputedFields: never
        Insert: {
          fingerprint: string
          hits?: number
          window_start: string
        }
        Update: {
          fingerprint?: string
          hits?: number
          window_start?: string
        }
        Relationships: []
      }
      radar_event_visitors: {
        Row: {
          day: string
          fingerprint: string
        }
        ComputedFields: never
        Insert: {
          day: string
          fingerprint: string
        }
        Update: {
          day?: string
          fingerprint?: string
        }
        Relationships: []
      }
      radar_events: {
        Row: {
          created_at: string
          fingerprint: string | null
          id: string
          kind: string
          query: string | null
          visitor_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          fingerprint?: string | null
          id?: string
          kind: string
          query?: string | null
          visitor_id: string
        }
        Update: {
          created_at?: string
          fingerprint?: string | null
          id?: string
          kind?: string
          query?: string | null
          visitor_id?: string
        }
        Relationships: []
      }
      radar_item_daily: {
        Row: {
          day: string
          item_id: string
          views: number
        }
        ComputedFields: never
        Insert: {
          day: string
          item_id: string
          views?: number
        }
        Update: {
          day?: string
          item_id?: string
          views?: number
        }
        Relationships: []
      }
      radar_items: {
        Row: {
          data: NonNullable<Json>
          id: string
          revision: number
          sort: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          data: NonNullable<Json>
          id: string
          revision?: number
          sort?: number
          updated_at?: string
        }
        Update: {
          data?: NonNullable<Json>
          id?: string
          revision?: number
          sort?: number
          updated_at?: string
        }
        Relationships: []
      }
      radar_items_public: {
        Row: {
          data: NonNullable<Json>
          id: string
          sort: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          data: NonNullable<Json>
          id: string
          sort?: number
          updated_at?: string
        }
        Update: {
          data?: NonNullable<Json>
          id?: string
          sort?: number
          updated_at?: string
        }
        Relationships: []
      }
      radar_publication_items: {
        Row: {
          data: NonNullable<Json>
          item_id: string
          name: string
          publication_id: string
          quadrant: string
          ring: string
        }
        ComputedFields: never
        Insert: {
          data: NonNullable<Json>
          item_id: string
          name: string
          publication_id: string
          quadrant: string
          ring: string
        }
        Update: {
          data?: NonNullable<Json>
          item_id?: string
          name?: string
          publication_id?: string
          quadrant?: string
          ring?: string
        }
        Relationships: [
          {
            foreignKeyName: "radar_publication_items_publication_id_fkey"
            columns: ["publication_id"]
            isOneToOne: false
            referencedRelation: "radar_publications"
            referencedColumns: ["id"]
          },
        ]
      }
      radar_publications: {
        Row: {
          categories: NonNullable<Json>
          changelog: string
          checksum: string
          created_at: string
          created_by: string | null
          edition: number | null
          id: string
          item_count: number
          published_at: string | null
          published_by: string | null
          release_date: string
          settings: Json | null
          status: string
          title: string
        }
        ComputedFields: never
        Insert: {
          categories?: NonNullable<Json>
          changelog?: string
          checksum?: string
          created_at?: string
          created_by?: string | null
          edition?: number | null
          id?: string
          item_count?: number
          published_at?: string | null
          published_by?: string | null
          release_date: string
          settings?: Json | null
          status?: string
          title: string
        }
        Update: {
          categories?: NonNullable<Json>
          changelog?: string
          checksum?: string
          created_at?: string
          created_by?: string | null
          edition?: number | null
          id?: string
          item_count?: number
          published_at?: string | null
          published_by?: string | null
          release_date?: string
          settings?: Json | null
          status?: string
          title?: string
        }
        Relationships: []
      }
      radar_publish_policy: {
        Row: {
          approved_only: boolean
          id: number
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          approved_only?: boolean
          id?: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          approved_only?: boolean
          id?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      radar_replace_ops: {
        Row: {
          created_at: string
          created_by: string | null
          idempotency_key: string
          result: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          idempotency_key: string
          result: NonNullable<Json>
        }
        Update: {
          created_at?: string
          created_by?: string | null
          idempotency_key?: string
          result?: NonNullable<Json>
        }
        Relationships: []
      }
      radar_search_miss_dismissals: {
        Row: {
          dismissed_at: string
          dismissed_by: string
          query_norm: string
          reason: string | null
        }
        ComputedFields: never
        Insert: {
          dismissed_at?: string
          dismissed_by: string
          query_norm: string
          reason?: string | null
        }
        Update: {
          dismissed_at?: string
          dismissed_by?: string
          query_norm?: string
          reason?: string | null
        }
        Relationships: []
      }
      radar_search_misses: {
        Row: {
          day: string
          hits: number
          last_at: string
          query_norm: string
          visitor: string
        }
        ComputedFields: never
        Insert: {
          day: string
          hits?: number
          last_at?: string
          query_norm: string
          visitor: string
        }
        Update: {
          day?: string
          hits?: number
          last_at?: string
          query_norm?: string
          visitor?: string
        }
        Relationships: []
      }
      radar_snapshots: {
        Row: {
          categories: Json | null
          created_at: string
          created_by: string | null
          id: string
          item_count: number
          items: NonNullable<Json>
          operation: string
          settings: Json | null
        }
        ComputedFields: never
        Insert: {
          categories?: Json | null
          created_at?: string
          created_by?: string | null
          id?: string
          item_count: number
          items: NonNullable<Json>
          operation: string
          settings?: Json | null
        }
        Update: {
          categories?: Json | null
          created_at?: string
          created_by?: string | null
          id?: string
          item_count?: number
          items?: NonNullable<Json>
          operation?: string
          settings?: Json | null
        }
        Relationships: []
      }
      request_assignments: {
        Row: {
          assigned_at: string
          assigned_by: string
          request_id: string
          reviewer_id: string
          stage: string
        }
        ComputedFields: never
        Insert: {
          assigned_at?: string
          assigned_by: string
          request_id: string
          reviewer_id: string
          stage: string
        }
        Update: {
          assigned_at?: string
          assigned_by?: string
          request_id?: string
          reviewer_id?: string
          stage?: string
        }
        Relationships: [
          {
            foreignKeyName: "request_assignments_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "technology_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      request_comments: {
        Row: {
          author_id: string
          body: string
          created_at: string
          id: string
          mentions: string[]
          parent_id: string | null
          request_id: string
          resolved_at: string | null
          resolved_by: string | null
        }
        ComputedFields: never
        Insert: {
          author_id: string
          body: string
          created_at?: string
          id?: string
          mentions?: string[]
          parent_id?: string | null
          request_id: string
          resolved_at?: string | null
          resolved_by?: string | null
        }
        Update: {
          author_id?: string
          body?: string
          created_at?: string
          id?: string
          mentions?: string[]
          parent_id?: string | null
          request_id?: string
          resolved_at?: string | null
          resolved_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "request_comments_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "request_comments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "request_comments_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "technology_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      request_decisions: {
        Row: {
          action: string
          actor_id: string
          created_at: string
          details: NonNullable<Json>
          id: number
          reason: string
          request_id: string
          round: number
          stage: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id: string
          created_at?: string
          details?: NonNullable<Json>
          id?: never
          reason?: string
          request_id: string
          round: number
          stage: string
        }
        Update: {
          action?: string
          actor_id?: string
          created_at?: string
          details?: NonNullable<Json>
          id?: never
          reason?: string
          request_id?: string
          round?: number
          stage?: string
        }
        Relationships: [
          {
            foreignKeyName: "request_decisions_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "technology_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      request_review_cover: {
        Row: {
          admin_id: string
          backup_id: string
          ends_on: string
          note: string
          starts_on: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          admin_id: string
          backup_id: string
          ends_on: string
          note?: string
          starts_on: string
          updated_at?: string
        }
        Update: {
          admin_id?: string
          backup_id?: string
          ends_on?: string
          note?: string
          starts_on?: string
          updated_at?: string
        }
        Relationships: []
      }
      request_review_marks: {
        Row: {
          request_id: string
          round: number
          started_at: string
        }
        ComputedFields: never
        Insert: {
          request_id: string
          round: number
          started_at?: string
        }
        Update: {
          request_id?: string
          round?: number
          started_at?: string
        }
        Relationships: []
      }
      request_tracking_settings: {
        Row: {
          due_soon_days: number
          email_delivery_released: boolean
          id: boolean
          sla_committee: number
          sla_in_review: number
          sla_submitted: number
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          due_soon_days?: number
          email_delivery_released?: boolean
          id?: boolean
          sla_committee?: number
          sla_in_review?: number
          sla_submitted?: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          due_soon_days?: number
          email_delivery_released?: boolean
          id?: boolean
          sla_committee?: number
          sla_in_review?: number
          sla_submitted?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      request_update_email_sends: {
        Row: {
          claimed_at: string | null
          code: string | null
          created_at: string
          request_id: string
          stage_key: string
          title: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          claimed_at?: string | null
          code?: string | null
          created_at?: string
          request_id: string
          stage_key: string
          title: string
          user_id: string
        }
        Update: {
          claimed_at?: string | null
          code?: string | null
          created_at?: string
          request_id?: string
          stage_key?: string
          title?: string
          user_id?: string
        }
        Relationships: []
      }
      review_cycle_policy: {
        Row: {
          criticality: string
          cycle_days: number
          id: number
          ring: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          criticality?: string
          cycle_days: number
          id?: number
          ring: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          criticality?: string
          cycle_days?: number
          id?: number
          ring?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      review_events: {
        Row: {
          actor: string | null
          created_at: string
          detail: NonNullable<Json>
          id: number
          item_id: string
          kind: string
          new_date: string | null
          old_date: string | null
          reason: string
        }
        ComputedFields: never
        Insert: {
          actor?: string | null
          created_at?: string
          detail?: NonNullable<Json>
          id?: number
          item_id: string
          kind: string
          new_date?: string | null
          old_date?: string | null
          reason?: string
        }
        Update: {
          actor?: string | null
          created_at?: string
          detail?: NonNullable<Json>
          id?: number
          item_id?: string
          kind?: string
          new_date?: string | null
          old_date?: string | null
          reason?: string
        }
        Relationships: []
      }
      saved_views: {
        Row: {
          created_at: string
          filters: NonNullable<Json>
          id: string
          name: string
          owner_id: string
          shared: boolean
          team: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          filters?: NonNullable<Json>
          id?: string
          name: string
          owner_id?: string
          shared?: boolean
          team?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          filters?: NonNullable<Json>
          id?: string
          name?: string
          owner_id?: string
          shared?: boolean
          team?: string
          updated_at?: string
        }
        Relationships: []
      }
      security_events: {
        Row: {
          action: string
          category: string
          details: string
          id: string
          ip_hash: string | null
          occurred_at: string
          request_id: string | null
          resource: string
          severity: string
          source: string
          trust: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          category: string
          details?: string
          id?: string
          ip_hash?: string | null
          occurred_at?: string
          request_id?: string | null
          resource?: string
          severity: string
          source: string
          trust: string
          user_id?: string | null
        }
        Update: {
          action?: string
          category?: string
          details?: string
          id?: string
          ip_hash?: string | null
          occurred_at?: string
          request_id?: string | null
          resource?: string
          severity?: string
          source?: string
          trust?: string
          user_id?: string | null
        }
        Relationships: []
      }
      security_events_archive: {
        Row: {
          action: string
          archived_at: string
          category: string
          details: string
          id: string
          ip_hash: string | null
          occurred_at: string
          request_id: string | null
          resource: string
          severity: string
          source: string
          trust: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          archived_at?: string
          category: string
          details: string
          id: string
          ip_hash?: string | null
          occurred_at: string
          request_id?: string | null
          resource: string
          severity: string
          source: string
          trust: string
          user_id?: string | null
        }
        Update: {
          action?: string
          archived_at?: string
          category?: string
          details?: string
          id?: string
          ip_hash?: string | null
          occurred_at?: string
          request_id?: string | null
          resource?: string
          severity?: string
          source?: string
          trust?: string
          user_id?: string | null
        }
        Relationships: []
      }
      security_setting_reviews: {
        Row: {
          applied_at: string | null
          base_version: string
          changes: NonNullable<Json>
          created_at: string
          decided_at: string | null
          decided_by: string | null
          expires_at: string
          id: string
          reason: string
          requested_by: string
          status: string
        }
        ComputedFields: never
        Insert: {
          applied_at?: string | null
          base_version: string
          changes: NonNullable<Json>
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          expires_at?: string
          id?: string
          reason: string
          requested_by: string
          status?: string
        }
        Update: {
          applied_at?: string | null
          base_version?: string
          changes?: NonNullable<Json>
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          expires_at?: string
          id?: string
          reason?: string
          requested_by?: string
          status?: string
        }
        Relationships: []
      }
      security_viewers: {
        Row: {
          granted_at: string
          granted_by: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          granted_at?: string
          granted_by?: string | null
          user_id: string
        }
        Update: {
          granted_at?: string
          granted_by?: string | null
          user_id?: string
        }
        Relationships: []
      }
      team_usage: {
        Row: {
          item_id: string
          note: string | null
          since: string
          status: string
          team_id: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          item_id: string
          note?: string | null
          since?: string
          status: string
          team_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          item_id?: string
          note?: string | null
          since?: string
          status?: string
          team_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "team_usage_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "radar_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "team_usage_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      team_usage_events: {
        Row: {
          action: string
          actor: string | null
          created_at: string
          detail: NonNullable<Json>
          id: number
          item_id: string | null
          team_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor?: string | null
          created_at?: string
          detail?: NonNullable<Json>
          id?: never
          item_id?: string | null
          team_id?: string | null
        }
        Update: {
          action?: string
          actor?: string | null
          created_at?: string
          detail?: NonNullable<Json>
          id?: never
          item_id?: string | null
          team_id?: string | null
        }
        Relationships: []
      }
      team_webhook_queue: {
        Row: {
          attempts: number
          change_event_id: number | null
          claimed_until: string | null
          created_at: string
          event: string
          from_ring: string | null
          id: number
          item_id: string
          item_snapshot: Json | null
          last_error: string | null
          reason: string | null
          request_id: string | null
          sent_at: string | null
          summary: Json | null
          to_ring: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          change_event_id?: number | null
          claimed_until?: string | null
          created_at?: string
          event?: string
          from_ring?: string | null
          id?: number
          item_id: string
          item_snapshot?: Json | null
          last_error?: string | null
          reason?: string | null
          request_id?: string | null
          sent_at?: string | null
          summary?: Json | null
          to_ring: string
        }
        Update: {
          attempts?: number
          change_event_id?: number | null
          claimed_until?: string | null
          created_at?: string
          event?: string
          from_ring?: string | null
          id?: number
          item_id?: string
          item_snapshot?: Json | null
          last_error?: string | null
          reason?: string | null
          request_id?: string | null
          sent_at?: string | null
          summary?: Json | null
          to_ring?: string
        }
        Relationships: []
      }
      teams: {
        Row: {
          created_at: string
          id: string
          name: string
          owner_user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          name: string
          owner_user_id?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          owner_user_id?: string | null
        }
        Relationships: []
      }
      tech_assessment_events: {
        Row: {
          action: string
          actor_id: string | null
          assessment_id: string
          created_at: string
          id: number
          payload: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          assessment_id: string
          created_at?: string
          id?: never
          payload?: NonNullable<Json>
        }
        Update: {
          action?: string
          actor_id?: string | null
          assessment_id?: string
          created_at?: string
          id?: never
          payload?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "tech_assessment_events_assessment_id_fkey"
            columns: ["assessment_id"]
            isOneToOne: false
            referencedRelation: "tech_assessments"
            referencedColumns: ["id"]
          },
        ]
      }
      tech_assessment_scores: {
        Row: {
          assessment_id: string
          criterion_key: string
          note: string
          score: number
        }
        ComputedFields: never
        Insert: {
          assessment_id: string
          criterion_key: string
          note?: string
          score: number
        }
        Update: {
          assessment_id?: string
          criterion_key?: string
          note?: string
          score?: number
        }
        Relationships: [
          {
            foreignKeyName: "tech_assessment_scores_assessment_id_fkey"
            columns: ["assessment_id"]
            isOneToOne: false
            referencedRelation: "tech_assessments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tech_assessment_scores_criterion_key_fkey"
            columns: ["criterion_key"]
            isOneToOne: false
            referencedRelation: "assessment_criteria"
            referencedColumns: ["key"]
          },
        ]
      }
      tech_assessments: {
        Row: {
          assessor_id: string
          created_at: string
          evidence_links: NonNullable<Json>
          id: string
          item_id: string
          next_review_date: string | null
          rationale: string
          status: string
          updated_at: string
          weighted_score: number | null
        }
        ComputedFields: never
        Insert: {
          assessor_id: string
          created_at?: string
          evidence_links?: NonNullable<Json>
          id?: string
          item_id: string
          next_review_date?: string | null
          rationale?: string
          status?: string
          updated_at?: string
          weighted_score?: number | null
        }
        Update: {
          assessor_id?: string
          created_at?: string
          evidence_links?: NonNullable<Json>
          id?: string
          item_id?: string
          next_review_date?: string | null
          rationale?: string
          status?: string
          updated_at?: string
          weighted_score?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "tech_assessments_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "radar_items"
            referencedColumns: ["id"]
          },
        ]
      }
      tech_feedback: {
        Row: {
          comment: string | null
          created_at: string
          helpful: boolean
          id: string
          item_id: string
          reasons: string[]
          voter: string
          voter_kind: string
        }
        ComputedFields: never
        Insert: {
          comment?: string | null
          created_at?: string
          helpful: boolean
          id?: string
          item_id: string
          reasons?: string[]
          voter: string
          voter_kind: string
        }
        Update: {
          comment?: string | null
          created_at?: string
          helpful?: boolean
          id?: string
          item_id?: string
          reasons?: string[]
          voter?: string
          voter_kind?: string
        }
        Relationships: []
      }
      tech_feedback_salt: {
        Row: {
          id: boolean
          salt: string
        }
        ComputedFields: never
        Insert: {
          id?: boolean
          salt?: string
        }
        Update: {
          id?: boolean
          salt?: string
        }
        Relationships: []
      }
      tech_feedback_settings: {
        Row: {
          id: boolean
          summary_delivery_released: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          id?: boolean
          summary_delivery_released?: boolean
          updated_at?: string
        }
        Update: {
          id?: boolean
          summary_delivery_released?: boolean
          updated_at?: string
        }
        Relationships: []
      }
      tech_feedback_summary_runs: {
        Row: {
          month: string
          ran_at: string
          result: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          month: string
          ran_at?: string
          result?: NonNullable<Json>
        }
        Update: {
          month?: string
          ran_at?: string
          result?: NonNullable<Json>
        }
        Relationships: []
      }
      technology_access_state: {
        Row: {
          assigned_at: string | null
          assigned_by: string | null
          created_on: string | null
          creator_id: string | null
          item_id: string
          owner_id: string | null
        }
        ComputedFields: never
        Insert: {
          assigned_at?: string | null
          assigned_by?: string | null
          created_on?: string | null
          creator_id?: string | null
          item_id: string
          owner_id?: string | null
        }
        Update: {
          assigned_at?: string | null
          assigned_by?: string | null
          created_on?: string | null
          creator_id?: string | null
          item_id?: string
          owner_id?: string | null
        }
        Relationships: []
      }
      technology_cybersecurity_grants: {
        Row: {
          granted_at: string
          granted_by: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          granted_at?: string
          granted_by: string
          user_id: string
        }
        Update: {
          granted_at?: string
          granted_by?: string
          user_id?: string
        }
        Relationships: []
      }
      technology_lifecycle: {
        Row: {
          advisories_checked_at: string | null
          advisory_count: number | null
          advisory_error: string | null
          advisory_ids: NonNullable<Json>
          advisory_more: boolean
          checked_at: string | null
          eol_checked_at: string | null
          eol_cycle: string | null
          eol_error: string | null
          eol_label: string | null
          eol_matched: string | null
          eol_product: string | null
          eol_releases: NonNullable<Json>
          item_id: string
          licence: string | null
          licence_changed_at: string | null
          licence_checked_at: string | null
          licence_error: string | null
          licence_previous: string | null
          licence_version: string | null
          package_ecosystem: string | null
          package_name: string | null
          release_notes_url: string | null
          sources_updated_at: string | null
          sources_updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          advisories_checked_at?: string | null
          advisory_count?: number | null
          advisory_error?: string | null
          advisory_ids?: NonNullable<Json>
          advisory_more?: boolean
          checked_at?: string | null
          eol_checked_at?: string | null
          eol_cycle?: string | null
          eol_error?: string | null
          eol_label?: string | null
          eol_matched?: string | null
          eol_product?: string | null
          eol_releases?: NonNullable<Json>
          item_id: string
          licence?: string | null
          licence_changed_at?: string | null
          licence_checked_at?: string | null
          licence_error?: string | null
          licence_previous?: string | null
          licence_version?: string | null
          package_ecosystem?: string | null
          package_name?: string | null
          release_notes_url?: string | null
          sources_updated_at?: string | null
          sources_updated_by?: string | null
        }
        Update: {
          advisories_checked_at?: string | null
          advisory_count?: number | null
          advisory_error?: string | null
          advisory_ids?: NonNullable<Json>
          advisory_more?: boolean
          checked_at?: string | null
          eol_checked_at?: string | null
          eol_cycle?: string | null
          eol_error?: string | null
          eol_label?: string | null
          eol_matched?: string | null
          eol_product?: string | null
          eol_releases?: NonNullable<Json>
          item_id?: string
          licence?: string | null
          licence_changed_at?: string | null
          licence_checked_at?: string | null
          licence_error?: string | null
          licence_previous?: string | null
          licence_version?: string | null
          package_ecosystem?: string | null
          package_name?: string | null
          release_notes_url?: string | null
          sources_updated_at?: string | null
          sources_updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "technology_lifecycle_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: true
            referencedRelation: "radar_items"
            referencedColumns: ["id"]
          },
        ]
      }
      technology_requests: {
        Row: {
          board_required: boolean | null
          committee_outcome: string | null
          conversation: NonNullable<Json>
          created_at: string
          decided_at: string | null
          financial_required: boolean
          id: string
          item_id: string | null
          kind: string
          payload: NonNullable<Json>
          published_at: string | null
          published_by: string | null
          revision: number
          round: number
          sla_decision_due_at: string | null
          sla_due_at: string | null
          sla_entered_at: string | null
          sla_stage: string | null
          stage: string
          stage_due_at: string | null
          status: string
          updated_at: string
          user_id: string
          request_stage_entered_at: string | null
          request_track_stage: string | null
        }
        ComputedFields: "request_stage_entered_at" | "request_track_stage"
        Insert: {
          board_required?: boolean | null
          committee_outcome?: string | null
          conversation?: NonNullable<Json>
          created_at?: string
          decided_at?: string | null
          financial_required?: boolean
          id?: string
          item_id?: string | null
          kind: string
          payload: NonNullable<Json>
          published_at?: string | null
          published_by?: string | null
          revision?: number
          round?: number
          sla_decision_due_at?: string | null
          sla_due_at?: string | null
          sla_entered_at?: string | null
          sla_stage?: string | null
          stage?: string
          stage_due_at?: string | null
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          board_required?: boolean | null
          committee_outcome?: string | null
          conversation?: NonNullable<Json>
          created_at?: string
          decided_at?: string | null
          financial_required?: boolean
          id?: string
          item_id?: string | null
          kind?: string
          payload?: NonNullable<Json>
          published_at?: string | null
          published_by?: string | null
          revision?: number
          round?: number
          sla_decision_due_at?: string | null
          sla_due_at?: string | null
          sla_entered_at?: string | null
          sla_stage?: string | null
          stage?: string
          stage_due_at?: string | null
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      technology_review_receipts: {
        Row: {
          actor: string
          completed_on: string
          id: number
          item_id: string
          transaction_id: number
        }
        ComputedFields: never
        Insert: {
          actor: string
          completed_on: string
          id?: never
          item_id: string
          transaction_id: number
        }
        Update: {
          actor?: string
          completed_on?: string
          id?: never
          item_id?: string
          transaction_id?: number
        }
        Relationships: []
      }
      technology_stewardship: {
        Row: {
          adr_links: string[]
          criticality: string
          dependencies: string[]
          item_id: string
          last_reviewed: string | null
          migration_milestone: string
          next_review: string | null
          owner_team: string
          owner_user_id: string | null
          plan_kind: string
          relations: NonNullable<Json>
          replacement_id: string | null
          revision: number
          sunset_date: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          adr_links?: string[]
          criticality?: string
          dependencies?: string[]
          item_id: string
          last_reviewed?: string | null
          migration_milestone?: string
          next_review?: string | null
          owner_team?: string
          owner_user_id?: string | null
          plan_kind?: string
          relations?: NonNullable<Json>
          replacement_id?: string | null
          revision?: number
          sunset_date?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          adr_links?: string[]
          criticality?: string
          dependencies?: string[]
          item_id?: string
          last_reviewed?: string | null
          migration_milestone?: string
          next_review?: string | null
          owner_team?: string
          owner_user_id?: string | null
          plan_kind?: string
          relations?: NonNullable<Json>
          replacement_id?: string | null
          revision?: number
          sunset_date?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      ticket_connector: {
        Row: {
          azdo_org: string | null
          azdo_project: string | null
          azdo_work_item_type: string | null
          delivery_released: boolean
          enabled: boolean
          events: string[]
          id: number
          jira_issue_type: string | null
          jira_project: string | null
          jira_site: string | null
          last_error: string | null
          last_test_at: string | null
          provider: string | null
          test_status: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          azdo_org?: string | null
          azdo_project?: string | null
          azdo_work_item_type?: string | null
          delivery_released?: boolean
          enabled?: boolean
          events?: string[]
          id?: number
          jira_issue_type?: string | null
          jira_project?: string | null
          jira_site?: string | null
          last_error?: string | null
          last_test_at?: string | null
          provider?: string | null
          test_status?: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          azdo_org?: string | null
          azdo_project?: string | null
          azdo_work_item_type?: string | null
          delivery_released?: boolean
          enabled?: boolean
          events?: string[]
          id?: number
          jira_issue_type?: string | null
          jira_project?: string | null
          jira_site?: string | null
          last_error?: string | null
          last_test_at?: string | null
          provider?: string | null
          test_status?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      ticket_queue: {
        Row: {
          attempts: number
          claimed_until: string | null
          created_at: string
          event: string
          id: number
          item_id: string | null
          last_error: string | null
          next_attempt_at: string | null
          provider: string | null
          sent_at: string | null
          source_ref: string
          status: string
          status_checked_at: string | null
          summary: NonNullable<Json>
          ticket_key: string | null
          ticket_status: string | null
          ticket_url: string | null
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          claimed_until?: string | null
          created_at?: string
          event: string
          id?: never
          item_id?: string | null
          last_error?: string | null
          next_attempt_at?: string | null
          provider?: string | null
          sent_at?: string | null
          source_ref: string
          status?: string
          status_checked_at?: string | null
          summary: NonNullable<Json>
          ticket_key?: string | null
          ticket_status?: string | null
          ticket_url?: string | null
        }
        Update: {
          attempts?: number
          claimed_until?: string | null
          created_at?: string
          event?: string
          id?: never
          item_id?: string | null
          last_error?: string | null
          next_attempt_at?: string | null
          provider?: string | null
          sent_at?: string | null
          source_ref?: string
          status?: string
          status_checked_at?: string | null
          summary?: NonNullable<Json>
          ticket_key?: string | null
          ticket_status?: string | null
          ticket_url?: string | null
        }
        Relationships: []
      }
      usage_aliases: {
        Row: {
          alias: string
          created_at: string
          created_by: string | null
          ecosystem: string
          id: string
          item_id: string | null
        }
        ComputedFields: never
        Insert: {
          alias: string
          created_at?: string
          created_by?: string | null
          ecosystem?: string
          id?: string
          item_id?: string | null
        }
        Update: {
          alias?: string
          created_at?: string
          created_by?: string | null
          ecosystem?: string
          id?: string
          item_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "usage_aliases_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "radar_items"
            referencedColumns: ["id"]
          },
        ]
      }
      usage_findings: {
        Row: {
          ecosystem: string
          manifest: string
          package: string
          repo_id: number
          version: string | null
        }
        ComputedFields: never
        Insert: {
          ecosystem: string
          manifest: string
          package: string
          repo_id: number
          version?: string | null
        }
        Update: {
          ecosystem?: string
          manifest?: string
          package?: string
          repo_id?: number
          version?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "usage_findings_repo_id_fkey"
            columns: ["repo_id"]
            isOneToOne: false
            referencedRelation: "usage_repos"
            referencedColumns: ["id"]
          },
        ]
      }
      usage_orgs: {
        Row: {
          created_at: string
          created_by: string | null
          enabled: boolean
          id: string
          last_attempt_at: string | null
          last_error: string | null
          last_scan_at: string | null
          last_status: string | null
          lease_token: string | null
          lease_until: string | null
          org: string
          scan_requested: boolean
          token_secret: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          enabled?: boolean
          id?: string
          last_attempt_at?: string | null
          last_error?: string | null
          last_scan_at?: string | null
          last_status?: string | null
          lease_token?: string | null
          lease_until?: string | null
          org: string
          scan_requested?: boolean
          token_secret?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          enabled?: boolean
          id?: string
          last_attempt_at?: string | null
          last_error?: string | null
          last_scan_at?: string | null
          last_status?: string | null
          lease_token?: string | null
          lease_until?: string | null
          org?: string
          scan_requested?: boolean
          token_secret?: string
        }
        Relationships: []
      }
      usage_repos: {
        Row: {
          id: number
          manifests: number
          name: string
          org_id: string
          pushed_at: string | null
          scanned_at: string
          truncated: boolean
        }
        ComputedFields: never
        Insert: {
          id?: never
          manifests?: number
          name: string
          org_id: string
          pushed_at?: string | null
          scanned_at?: string
          truncated?: boolean
        }
        Update: {
          id?: never
          manifests?: number
          name?: string
          org_id?: string
          pushed_at?: string | null
          scanned_at?: string
          truncated?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "usage_repos_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "usage_orgs"
            referencedColumns: ["id"]
          },
        ]
      }
      user_follow_scopes: {
        Row: {
          quadrants: string[]
          rings: string[]
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          quadrants?: string[]
          rings?: string[]
          updated_at?: string
          user_id: string
        }
        Update: {
          quadrants?: string[]
          rings?: string[]
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      user_follows: {
        Row: {
          item_ids: string[]
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          item_ids?: string[]
          updated_at?: string
          user_id: string
        }
        Update: {
          item_ids?: string[]
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      webhook_channels: {
        Row: {
          created_at: string
          enabled: boolean
          events: string[]
          id: string
          kind: string
          last_test_at: string | null
          name: string
          test_status: string
          tested_at: string | null
          updated_by: string | null
          url: string
          url_secret: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          enabled?: boolean
          events?: string[]
          id?: string
          kind: string
          last_test_at?: string | null
          name: string
          test_status?: string
          tested_at?: string | null
          updated_by?: string | null
          url: string
          url_secret?: string | null
        }
        Update: {
          created_at?: string
          enabled?: boolean
          events?: string[]
          id?: string
          kind?: string
          last_test_at?: string | null
          name?: string
          test_status?: string
          tested_at?: string | null
          updated_by?: string | null
          url?: string
          url_secret?: string | null
        }
        Relationships: []
      }
      webhook_deliveries: {
        Row: {
          attempts: number
          channel_id: string
          last_error: string | null
          next_attempt_at: string | null
          queue_id: number
          sent_at: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          channel_id: string
          last_error?: string | null
          next_attempt_at?: string | null
          queue_id: number
          sent_at?: string | null
          status: string
        }
        Update: {
          attempts?: number
          channel_id?: string
          last_error?: string | null
          next_attempt_at?: string | null
          queue_id?: number
          sent_at?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "webhook_deliveries_channel_id_fkey"
            columns: ["channel_id"]
            isOneToOne: false
            referencedRelation: "webhook_channels"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "webhook_deliveries_queue_id_fkey"
            columns: ["queue_id"]
            isOneToOne: false
            referencedRelation: "team_webhook_queue"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      feature_flags_public: {
        Row: {
          audience: string | null
          enabled: boolean | null
          key: string | null
        }
        ComputedFields: never
        Insert: {
          audience?: string | null
          enabled?: boolean | null
          key?: string | null
        }
        Update: {
          audience?: string | null
          enabled?: boolean | null
          key?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "feature_flags_key_fkey"
            columns: ["key"]
            isOneToOne: true
            referencedRelation: "feature_registry"
            referencedColumns: ["key"]
          },
          {
            foreignKeyName: "feature_flags_key_fkey"
            columns: ["key"]
            isOneToOne: true
            referencedRelation: "feature_registry_defaults"
            referencedColumns: ["key"]
          },
        ]
      }
      feature_registry_defaults: {
        Row: {
          core: boolean | null
          default_on: boolean | null
          depends_on: string[] | null
          depends_on_any: string[] | null
          key: string | null
        }
        ComputedFields: never
        Insert: {
          core?: boolean | null
          default_on?: boolean | null
          depends_on?: string[] | null
          depends_on_any?: string[] | null
          key?: string | null
        }
        Update: {
          core?: boolean | null
          default_on?: boolean | null
          depends_on?: string[] | null
          depends_on_any?: string[] | null
          key?: string | null
        }
        Relationships: []
      }
    }
    Functions: {
      active_admin_ids: { Args: Record<PropertyKey, never>; Returns: string[] }
      add_working_days: { Args: { _from: string; _n: number }; Returns: string }
      admin_account_action_decide: {
        Args: { _approve: boolean; _id: string }
        Returns: string
      }
      admin_account_action_request: {
        Args: {
          _action: string
          _role?: Database["public"]["Enums"]["app_role"]
          _target: string
        }
        Returns: string
      }
      admin_auth_events: {
        Args: { _limit?: number }
        Returns: {
          action: string
          created_at: string
          email: string
          source: string
        }[]
      }
      admin_change_queue: {
        Args: { _limit?: number; _status?: string }
        Returns: {
          action: string
          actor: string
          created_at: string
          details: string
          email: string
          id: string
          outcome: string
          review_note: string
          reviewed_at: string
          reviewer_email: string
          target: string
          trusted: boolean
          verdict: string
        }[]
      }
      admin_change_review: {
        Args: { _activity_id: string; _note?: string; _verdict: string }
        Returns: undefined
      }
      admin_identity_authorize: {
        Args: {
          _action: string
          _actor: string
          _email?: string
          _id: string
          _target: string
          _token: string
        }
        Returns: boolean
      }
      admin_identity_claim: {
        Args: { _actor: string; _id: string; _kind: string; _retry?: boolean }
        Returns: Json
      }
      admin_identity_finish: {
        Args: {
          _failure?: string
          _id: string
          _success: boolean
          _token: string
        }
        Returns: undefined
      }
      admin_identity_reconcile: {
        Args: {
          _evidence: string
          _id: string
          _operator: string
          _quiesced: boolean
          _resolution: string
          _reviewer: string
          _token: string
        }
        Returns: string
      }
      admin_list_users: {
        Args: {
          _limit?: number
          _offset?: number
          _role?: string
          _search?: string
        }
        Returns: {
          created_at: string
          email: string
          last_sign_in_at: string
          role: string
          suspended: boolean
          total_count: number
          user_id: string
        }[]
      }
      admin_recent_role: { Args: { _target: string }; Returns: boolean }
      adopt_clearance_grant: {
        Args: { _item: string; _note: string; _request: string }
        Returns: string
      }
      adopt_clearance_withdraw: { Args: { _id: string }; Returns: undefined }
      adopt_security_due: {
        Args: { _days?: number }
        Returns: {
          due: boolean
          item_id: string
          last_checked_at: string
          name: string
          quadrant: string
        }[]
      }
      adopt_security_review_add: {
        Args: { _item: string; _note: string; _outcome: string }
        Returns: string
      }
      ai_begin:
        | {
            Args: {
              _input_chars: number
              _key: string
              _kind: string
              _user: string
            }
            Returns: Json
          }
        | {
            Args: {
              _input_chars: number
              _key: string
              _kind: string
              _model: string
              _user: string
            }
            Returns: Json
          }
      ai_begin_attributed: {
        Args: {
          _input_chars: number
          _key: string
          _kind: string
          _model: string
          _provider: string
          _scheduled?: boolean
          _user: string
        }
        Returns: Json
      }
      ai_begin_budget_core:
        | {
            Args: {
              _input_chars: number
              _key: string
              _kind: string
              _user: string
            }
            Returns: Json
          }
        | {
            Args: {
              _input_chars: number
              _key: string
              _kind: string
              _model: string
              _user: string
            }
            Returns: Json
          }
      ai_begin_scheduled:
        | { Args: { _input_chars: number; _key: string }; Returns: Json }
        | {
            Args: { _input_chars: number; _key: string; _model: string }
            Returns: Json
          }
      ai_begin_scheduled_before_trends: {
        Args: { _input_chars: number; _key: string; _model: string }
        Returns: Json
      }
      ai_finish_observed: {
        Args: {
          _calls: number
          _error: string
          _estimated: boolean
          _id: string
          _latency: number
          _output_chars: number
          _request_ids: string[]
          _status: string
          _tokens_in: number
          _tokens_out: number
        }
        Returns: undefined
      }
      ai_limits_set: { Args: { _daily: number }; Returns: undefined }
      ai_release_block: { Args: { _user: string }; Returns: undefined }
      ai_security_record: {
        Args: { _code: string; _confidence?: string; _user: string }
        Returns: Json
      }
      ai_suggestion_accept_item: {
        Args: {
          _id: string
          _item_id: string
          _item_key: string
          _kind: string
          _payload: Json
        }
        Returns: string
      }
      ai_suggestion_review: {
        Args: { _id: string; _note: string; _status: string }
        Returns: undefined
      }
      ai_suggestion_review_item: {
        Args: { _id: string; _item_key: string; _status: string }
        Returns: undefined
      }
      ai_trends_claim: {
        Args: { _key: string; _period: string; _scheduled: boolean }
        Returns: Json
      }
      ai_trends_finish: {
        Args: {
          _error: string
          _host: string
          _model: string
          _report: Json
          _token: string
        }
        Returns: boolean
      }
      ai_trends_read: { Args: Record<PropertyKey, never>; Returns: Json }
      ai_usage_policy: { Args: Record<PropertyKey, never>; Returns: Json }
      ai_usage_summary: { Args: Record<PropertyKey, never>; Returns: Json }
      ai_view_spec_ok: { Args: { _s: Json }; Returns: boolean }
      api_key_create: {
        Args: {
          _expires_at: string
          _hash: string
          _name: string
          _prefix: string
          _scopes: string[]
        }
        Returns: string
      }
      api_key_revoke: { Args: { _id: string }; Returns: undefined }
      api_key_verify: {
        Args: { _hash: string }
        Returns: {
          id: string
          scopes: string[]
        }[]
      }
      api_keys_list: {
        Args: Record<PropertyKey, never>
        Returns: {
          created_at: string
          created_by: string
          expires_at: string
          id: string
          last_used_at: string
          name: string
          prefix: string
          revoked_at: string
          scopes: string[]
        }[]
      }
      api_rate_hit: {
        Args: { _client: string; _endpoint: string; _tier: string }
        Returns: Json
      }
      api_rate_hit_window: {
        Args: {
          _client: string
          _endpoint: string
          _limit: number
          _window_seconds: number
        }
        Returns: Json
      }
      api_rate_top: {
        Args: Record<PropertyKey, never>
        Returns: {
          client_hash: string
          endpoint: string
          last_seen: string
          limited: number
        }[]
      }
      architecture_catalog: { Args: Record<PropertyKey, never>; Returns: Json }
      architecture_drift_notice: {
        Args: { _count: number; _key: string }
        Returns: number
      }
      assert_admin_removable: { Args: { _target: string }; Returns: undefined }
      assessment_compute_score: {
        Args: { _assessment_id: string }
        Returns: number
      }
      assessment_criteria_save: { Args: { _criteria: Json }; Returns: Json }
      assessment_set_status: {
        Args: { _assessment_id: string; _status: string }
        Returns: Json
      }
      assessment_upsert: {
        Args: {
          _assessment_id?: string
          _evidence_links: Json
          _item_id: string
          _next_review_date: string
          _rationale: string
          _scores: Json
        }
        Returns: Json
      }
      audit_log_export: { Args: { _rows: number }; Returns: undefined }
      audit_prune: { Args: Record<PropertyKey, never>; Returns: number }
      audit_record: {
        Args: {
          _action: string
          _actor: string
          _details?: string
          _outcome: string
          _target: string
        }
        Returns: undefined
      }
      bootstrap_admin: {
        Args: { _mode?: string; _user_id: string }
        Returns: undefined
      }
      can_access_request: {
        Args: { _id: string; _uid: string }
        Returns: boolean
      }
      can_access_request_path: {
        Args: { _path: string; _uid: string }
        Returns: boolean
      }
      can_edit_items: { Args: { _user_id: string }; Returns: boolean }
      can_edit_quadrant: {
        Args: { _quadrant: string; _uid: string }
        Returns: boolean
      }
      change_lines: {
        Args: { _new: Json; _old: Json; _skip: string[] }
        Returns: string
      }
      change_short: { Args: { _v: Json }; Returns: string }
      comment_authors: {
        Args: { _ids: string[] }
        Returns: {
          display_name: string
          user_id: string
        }[]
      }
      credential_request_decide: {
        Args: { _actor: string; _approve: boolean; _id: string }
        Returns: {
          action: string
          created_at: string
          decided_at: string | null
          decided_by: string | null
          expires_at: string
          id: string
          new_email: string | null
          requested_by: string
          status: string
          target_user: string
        }
        SetofOptions: {
          from: "*"
          to: "admin_credential_requests"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      cyber_approver_ids: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      cyber_worklist: { Args: Record<PropertyKey, never>; Returns: Json }
      data_cleanup: { Args: { _dry_run?: boolean }; Returns: Json }
      demo_snapshot_build: { Args: Record<PropertyKey, never>; Returns: Json }
      demo_snapshot_capture: { Args: { _note: string }; Returns: string }
      dependency_monitor_summary: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      dependency_scan_ingest: {
        Args: { _nonce: string; _report: Json; _sent_at: string }
        Returns: Json
      }
      editor_quadrants_set: {
        Args: { _quadrants: string[]; _user: string }
        Returns: number
      }
      email_topic_set: {
        Args: { _enabled: boolean; _key: string }
        Returns: undefined
      }
      evaluation_reminder_config: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      evaluation_reminder_email_claim: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      evaluation_reminder_plan: {
        Args: { _days: number; _today: string }
        Returns: Json
      }
      evaluation_reminder_preview: { Args: { _days?: number }; Returns: Json }
      evaluation_reminder_require_admin: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      evaluation_reminder_run: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      evaluation_reminder_save: {
        Args: { _days: number; _reason: string }
        Returns: undefined
      }
      exit_plan_can_edit: {
        Args: {
          _plan: Omit<
            Database["public"]["Tables"]["exit_plans"]["Row"],
            Database["public"]["Tables"]["exit_plans"]["ComputedFields"]
          >
          _uid: string
        }
        Returns: boolean
      }
      exit_plan_get: { Args: { _item: string }; Returns: Json }
      exit_plan_open: {
        Args: { _item: string; _reason: string }
        Returns: string
      }
      exit_plan_open_internal: {
        Args: { _actor: string; _item: string; _reason: string }
        Returns: string
      }
      exit_plan_reminder_plan: { Args: { _today: string }; Returns: Json }
      exit_plan_reminder_preview: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      exit_plan_reminder_run: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      exit_plan_require: { Args: { _uid: string }; Returns: undefined }
      exit_plan_save: {
        Args: {
          _expected_revision: number
          _p: Json
          _plan: string
          _reason: string
        }
        Returns: number
      }
      exit_plan_step_save: {
        Args: {
          _expected_revision: number
          _p: Json
          _plan: string
          _step: string
        }
        Returns: number
      }
      feature_actor_names: { Args: { _ids: string[] }; Returns: Json }
      feature_allowed: {
        Args: { _key: string; _seen?: string[]; _uid?: string }
        Returns: boolean
      }
      feature_enabled: {
        Args: { _key: string; _seen?: string[] }
        Returns: boolean
      }
      feature_flag_set: {
        Args: { _changes: Json; _reason: string }
        Returns: Json
      }
      feature_flags_admin: { Args: Record<PropertyKey, never>; Returns: Json }
      feature_require: {
        Args: { _key: string; _uid?: string }
        Returns: undefined
      }
      feature_require_operation: { Args: { _key: string }; Returns: undefined }
      gov_action_progress: {
        Args: { _id: string; _progress: number; _status: string }
        Returns: undefined
      }
      gov_action_save: { Args: { _id: string; _p: Json }; Returns: string }
      gov_agenda_order: {
        Args: { _ids: string[]; _meeting: string }
        Returns: undefined
      }
      gov_attendance_set: {
        Args: { _meeting: string; _member: string; _status: string }
        Returns: undefined
      }
      gov_can_read: { Args: { _u: string }; Returns: boolean }
      gov_can_run: { Args: { _u: string }; Returns: boolean }
      gov_circulation_open: {
        Args: { _days: number; _item: string }
        Returns: undefined
      }
      gov_decide: { Args: { _item: string; _p: Json }; Returns: string }
      gov_decision_apply: { Args: { _id: string }; Returns: undefined }
      gov_decision_review: {
        Args: { _id: string; _note: string; _status: string }
        Returns: undefined
      }
      gov_exception_save: { Args: { _id: string; _p: Json }; Returns: string }
      gov_fast_track: { Args: { _item: string; _p: Json }; Returns: string }
      gov_is_manager: { Args: { _u: string }; Returns: boolean }
      gov_is_recused: {
        Args: { _item: string; _member: string }
        Returns: boolean
      }
      gov_is_voter: {
        Args: {
          m: Omit<
            Database["public"]["Tables"]["gov_members"]["Row"],
            Database["public"]["Tables"]["gov_members"]["ComputedFields"]
          >
        }
        Returns: boolean
      }
      gov_item_ai_summary: {
        Args: { _id: string; _text: string }
        Returns: undefined
      }
      gov_item_from_request: {
        Args: { _note: string; _request: string }
        Returns: string
      }
      gov_item_requirement: {
        Args: { _done: boolean; _id: string; _key: string }
        Returns: undefined
      }
      gov_item_save: { Args: { _id: string; _p: Json }; Returns: string }
      gov_item_schedule: {
        Args: { _id: string; _meeting: string }
        Returns: undefined
      }
      gov_item_set_status: {
        Args: { _id: string; _status: string }
        Returns: undefined
      }
      gov_meeting_advance: {
        Args: { _id: string; _to: string }
        Returns: undefined
      }
      gov_meeting_delete: { Args: { _id: string }; Returns: undefined }
      gov_meeting_save: { Args: { _id: string; _p: Json }; Returns: string }
      gov_member_of: { Args: { _u: string }; Returns: string }
      gov_member_save: { Args: { _id: string; _p: Json }; Returns: string }
      gov_metrics: { Args: { _from: string; _to: string }; Returns: Json }
      gov_minutes_approve: { Args: { _meeting: string }; Returns: undefined }
      gov_minutes_save: {
        Args: { _body: string; _meeting: string }
        Returns: undefined
      }
      gov_public_decisions: {
        Args: { _technology?: string }
        Returns: {
          applied: boolean
          channel: string
          condition_expires: string
          conditions: string
          consequences: string
          decided_at: string
          decision: string
          outcome: string
          proposed_ring: string
          ref: number
          technology_id: string
          title: string
        }[]
      }
      gov_record_decision: {
        Args: {
          _channel: string
          _item: string
          _p: Json
          _t: Json
          _u: string
        }
        Returns: string
      }
      gov_recusal_set: {
        Args: { _item: string; _member: string; _note: string; _on: boolean }
        Returns: undefined
      }
      gov_reminder_counts: { Args: Record<PropertyKey, never>; Returns: Json }
      gov_require: { Args: { _level: string }; Returns: string }
      gov_requirements_done: { Args: { _r: Json }; Returns: boolean }
      gov_requirements_template: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      gov_self_or_staff: { Args: { _u: string }; Returns: boolean }
      gov_settings_save: { Args: { _p: Json }; Returns: undefined }
      gov_sync_request: {
        Args: {
          _actor: string
          _item: Omit<
            Database["public"]["Tables"]["gov_items"]["Row"],
            Database["public"]["Tables"]["gov_items"]["ComputedFields"]
          >
          _outcome: string
          _text: string
        }
        Returns: undefined
      }
      gov_tally: { Args: { _item: string }; Returns: Json }
      gov_target_delete: { Args: { _id: string }; Returns: undefined }
      gov_target_save: { Args: { _id: string; _p: Json }; Returns: string }
      gov_vote_cast: {
        Args: { _item: string; _vote: string }
        Returns: undefined
      }
      gov_vote_open: { Args: { _item: string }; Returns: string }
      gov_vote_record: {
        Args: { _item: string; _member: string; _vote: string }
        Returns: undefined
      }
      gov_vote_write: {
        Args: { _by: string; _item: string; _member: string; _vote: string }
        Returns: undefined
      }
      governance_next_stage: {
        Args: { _financial: boolean; _stage: string }
        Returns: string
      }
      governance_policy_save: {
        Args: {
          _allow_reopen: boolean
          _allow_self_approval: boolean
          _financial_default: boolean
          _quorum: number
          _sla_days: Json
        }
        Returns: Json
      }
      governance_reviewers: {
        Args: Record<PropertyKey, never>
        Returns: {
          email: string
          role: string
          user_id: string
        }[]
      }
      governance_set_git_sync_mode: { Args: { _mode: string }; Returns: string }
      governance_set_static_sync_secret: {
        Args: { _allow: boolean }
        Returns: boolean
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      history_date: { Args: { _v: string }; Returns: string }
      history_keep_latest: { Args: { _h: Json; _n?: number }; Returns: Json }
      hold_compliance_report: {
        Args: Record<PropertyKey, never>
        Returns: {
          item_id: string
          item_name: string
          kind: string
          quadrant: string
          ring: string
          since: string
          status: string
          team_name: string
        }[]
      }
      home_layout_color_valid: { Args: { v: Json }; Returns: boolean }
      home_layout_default: { Args: Record<PropertyKey, never>; Returns: Json }
      home_layout_read: { Args: Record<PropertyKey, never>; Returns: Json }
      home_layout_save: {
        Args: {
          _action: string
          _confirmation?: string
          _expected: string
          _layout: Json
          _version?: string
        }
        Returns: Json
      }
      home_layout_valid: { Args: { v: Json }; Returns: boolean }
      ingest_radar_event: {
        Args: {
          _client: string
          _kind: string
          _query: string
          _results?: number
        }
        Returns: string
      }
      insights_require_admin: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      is_active_admin: { Args: { _user_id: string }; Returns: boolean }
      is_cyber_approver: { Args: { _uid: string }; Returns: boolean }
      is_not_suspended: { Args: { _user_id: string }; Returns: boolean }
      is_role_holder: { Args: { _user_id: string }; Returns: boolean }
      is_working_day: { Args: { _d: string }; Returns: boolean }
      item_comment_add: {
        Args: { _body: string; _item_id: string; _parent_id?: string }
        Returns: string
      }
      item_comment_edit: {
        Args: { _body: string; _id: string }
        Returns: undefined
      }
      item_comment_hide: {
        Args: { _id: string; _reason: string }
        Returns: undefined
      }
      item_comment_unhide: { Args: { _id: string }; Returns: undefined }
      lifecycle_can_edit: { Args: { _item: string }; Returns: boolean }
      lifecycle_claim: { Args: { _limit: number }; Returns: Json }
      lifecycle_eol_plan: {
        Args: { _today: string }
        Returns: {
          cycle: string
          eol: string
          item_id: string
          name: string
          recipients: string[]
          stage: string
        }[]
      }
      lifecycle_finish: {
        Args: { _result: Json; _token: string }
        Returns: Json
      }
      lifecycle_licence_notices_release: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      lifecycle_may_edit: {
        Args: { _item: string; _uid: string }
        Returns: boolean
      }
      lifecycle_record: {
        Args: { _facts: Json; _item: string; _token: string }
        Returns: Json
      }
      lifecycle_set_sources: {
        Args: {
          _ecosystem: string
          _eol_cycle: string
          _eol_product: string
          _item: string
          _package: string
          _release_notes: string
        }
        Returns: undefined
      }
      log_client_signin: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      mentioned_users: {
        Args: { _candidates: string[]; _text: string }
        Returns: string[]
      }
      move_reason_ok: { Args: { _r: string }; Returns: boolean }
      notification_email_claim: {
        Args: { _limit: number }
        Returns: {
          id: number
          item_id: string
          kind: string
          request_id: string
          title: string
          topic: string
          user_id: string
        }[]
      }
      notification_email_done: {
        Args: { _id: number; _ok: boolean }
        Returns: undefined
      }
      notification_email_topic: {
        Args: { _kind: string; _request: string }
        Returns: string
      }
      notifications_mark_read: { Args: { _ids: number[] }; Returns: number }
      notify_enqueue: {
        Args: {
          _ar: string
          _en: string
          _item: string
          _key: string
          _kind: string
        }
        Returns: undefined
      }
      notify_fanout: {
        Args: {
          _o: Omit<
            Database["public"]["Tables"]["notification_outbox"]["Row"],
            Database["public"]["Tables"]["notification_outbox"]["ComputedFields"]
          >
        }
        Returns: number
      }
      notify_process: {
        Args: {
          _o: Omit<
            Database["public"]["Tables"]["notification_outbox"]["Row"],
            Database["public"]["Tables"]["notification_outbox"]["ComputedFields"]
          >
        }
        Returns: undefined
      }
      notify_request_owner: {
        Args: {
          _ar: string
          _en: string
          _key: string
          _r: Omit<
            Database["public"]["Tables"]["technology_requests"]["Row"],
            Database["public"]["Tables"]["technology_requests"]["ComputedFields"]
          >
        }
        Returns: undefined
      }
      notify_retry_pending: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      notify_users: {
        Args: {
          _ar: string
          _en: string
          _item: string
          _key: string
          _kind: string
          _user_ids: string[]
        }
        Returns: undefined
      }
      operational_health: { Args: Record<PropertyKey, never>; Returns: Json }
      ops_access: { Args: Record<PropertyKey, never>; Returns: boolean }
      ops_error_record: {
        Args: {
          _app_version: string
          _category: string
          _environment: string
          _fingerprint: string
          _message: string
          _module: string
          _request_id: string
          _severity: string
          _stack: string
          _trust: string
        }
        Returns: Json
      }
      ops_error_set_status: {
        Args: { _id: string; _status: string }
        Returns: undefined
      }
      ops_errors_search: {
        Args: {
          _categories?: string[]
          _environment?: string
          _from?: string
          _id?: string
          _limit?: number
          _module?: string
          _offset?: number
          _q?: string
          _severities?: string[]
          _statuses?: string[]
          _to?: string
        }
        Returns: {
          app_version: string
          category: string
          environment: string
          fingerprint: string
          first_seen: string
          id: string
          last_request_id: string
          last_seen: string
          message: string
          module: string
          occurrences: number
          severity: string
          stack: string
          status: string
          status_at: string
          total: number
          trust: string
        }[]
      }
      ops_errors_summary: {
        Args: { _from?: string; _to?: string }
        Returns: Json
      }
      ops_health_record: {
        Args: {
          _code: string
          _latency: number
          _service: string
          _source: string
          _status: string
        }
        Returns: Json
      }
      ops_health_summary: { Args: { _days?: number }; Returns: Json }
      ops_job_failed: {
        Args: { _detail: string; _job: string }
        Returns: undefined
      }
      ops_monitoring_prune: { Args: { _dry_run?: boolean }; Returns: Json }
      ops_monitoring_prune_preview: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      ops_notify_admins: {
        Args: { _item: string; _key: string; _text: string }
        Returns: undefined
      }
      ops_require: { Args: Record<PropertyKey, never>; Returns: boolean }
      ops_require_admin: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      ops_service_config_set: {
        Args: {
          _degraded: number
          _enabled: boolean
          _fail: number
          _interval: number
          _notify: boolean
          _recover: number
          _service: string
          _timeout: number
        }
        Returns: undefined
      }
      ops_services_due: {
        Args: { _force?: boolean }
        Returns: {
          degraded_ms: number
          key: string
          mode: string
          timeout_ms: number
        }[]
      }
      ops_trends_late_check: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      perm_can_quadrant: {
        Args: { _edit: boolean; _q: string; _uid: string }
        Returns: boolean
      }
      perm_can_service: {
        Args: { _need: string; _svc: string; _uid: string }
        Returns: boolean
      }
      perm_can_technology: {
        Args: { _edit: boolean; _item: string; _uid: string }
        Returns: boolean
      }
      perm_group_delete: { Args: { _id: string }; Returns: undefined }
      perm_group_save: {
        Args: { _description: string; _id: string; _name: string }
        Returns: string
      }
      perm_group_set_members: {
        Args: { _group: string; _users: string[] }
        Returns: number
      }
      perm_level_rank: { Args: { _l: string }; Returns: number }
      perm_live: { Args: { _exp: string }; Returns: boolean }
      perm_my_denied_services: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      perm_my_locked_technologies: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      perm_my_services: {
        Args: Record<PropertyKey, never>
        Returns: {
          level: string
          service_key: string
        }[]
      }
      perm_require_admin: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      perm_require_service: { Args: { _svc: string }; Returns: undefined }
      perm_service_denied: {
        Args: { _svc: string; _uid: string }
        Returns: boolean
      }
      perm_service_level: {
        Args: { _svc: string; _uid: string }
        Returns: string
      }
      perm_set_quadrant_grant: {
        Args: {
          _expires?: string
          _level: string
          _quadrant: string
          _subject: string
          _subject_type: string
        }
        Returns: undefined
      }
      perm_set_service_grant: {
        Args: {
          _expires?: string
          _level: string
          _service: string
          _subject: string
          _subject_type: string
        }
        Returns: undefined
      }
      perm_set_technology_grant: {
        Args: {
          _expires?: string
          _item: string
          _level: string
          _subject: string
          _subject_type: string
        }
        Returns: undefined
      }
      perm_set_user_groups: {
        Args: { _groups: string[]; _user: string }
        Returns: number
      }
      perm_sync_quadrant_groups: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      perm_sync_quadrant_groups_core: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      perm_technology_locked: {
        Args: { _item: string; _uid: string }
        Returns: boolean
      }
      public_holiday_remove: { Args: { _day: string }; Returns: Json }
      public_holiday_save: {
        Args: { _day: string; _name: string }
        Returns: Json
      }
      quarterly_report_schedule_get: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      quarterly_report_schedule_recipients: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      quarterly_report_schedule_save: {
        Args: { _enabled: boolean; _recipients: string[] }
        Returns: Json
      }
      r11_may_inspect: { Args: { _target: string }; Returns: boolean }
      radar_config_public: {
        Args: Record<PropertyKey, never>
        Returns: {
          key: string
          updated_at: string
          value: Json
        }[]
      }
      radar_create_draft: {
        Args: { _changelog: string; _release_date: string; _title: string }
        Returns: string
      }
      radar_discard_draft: { Args: { _id: string }; Returns: undefined }
      radar_import_batch: {
        Args: { _items: Json; _mode: string; _reason: string }
        Returns: Json
      }
      radar_item_status_dates: {
        Args: Record<PropertyKey, never>
        Returns: {
          first_seen_at: string
          item_id: string
          last_reviewed_at: string
        }[]
      }
      radar_logo_valid: { Args: { _logo: Json }; Returns: boolean }
      radar_metrics: {
        Args: { _from: string; _to: string; _tz: string }
        Returns: Json
      }
      radar_mutate_item: {
        Args: {
          _expected_revision: number
          _item: Json
          _op: string
          _reason: string
          _source?: string
        }
        Returns: Json
      }
      radar_prepublish_check: {
        Args: Record<PropertyKey, never>
        Returns: {
          code: string
          item_id: string
          level: string
          message: string
        }[]
      }
      radar_publish: { Args: { _id: string }; Returns: Json }
      radar_refresh_public: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      radar_relations_public: {
        Args: Record<PropertyKey, never>
        Returns: {
          source: string
          target: string
          type: string
        }[]
      }
      radar_replace_all: {
        Args: {
          _categories: Json
          _idempotency_key: string
          _items: Json
          _operation: string
          _settings: Json
          _simulate_failure?: boolean
        }
        Returns: Json
      }
      radar_restore_snapshot: {
        Args: {
          _idempotency_key: string
          _simulate_failure?: boolean
          _snapshot_id: string
        }
        Returns: Json
      }
      radar_scheduled_backup: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      radar_set_current_edition: {
        Args: { _id: string; _reason: string }
        Returns: undefined
      }
      radar_set_publish_policy: {
        Args: { _approved_only: boolean }
        Returns: number
      }
      radar_sso_domain: { Args: Record<PropertyKey, never>; Returns: string }
      radar_sync_batch: {
        Args: { _items: Json; _reason: string; _ref: string }
        Returns: Json
      }
      radar_sync_git: {
        Args: {
          _items: Json
          _reason: string
          _ref: string
          _remove_missing?: boolean
        }
        Returns: Json
      }
      radar_validate_item_fields: { Args: { _data: Json }; Returns: undefined }
      recovery_admin_eligible: { Args: { _uid: string }; Returns: boolean }
      recovery_attempt_hit: {
        Args: { _client: string; _scope: string }
        Returns: Json
      }
      release_drift_facts: { Args: Record<PropertyKey, never>; Returns: Json }
      reply_technology_request: {
        Args: { _id: string; _message: string }
        Returns: undefined
      }
      request_act: {
        Args: {
          _action: string
          _assignee?: string
          _expected_revision?: number
          _financial?: boolean
          _id: string
          _reason: string
        }
        Returns: Json
      }
      request_comment_access: { Args: { _request: string }; Returns: boolean }
      request_comment_add: {
        Args: {
          _body: string
          _mentions?: string[]
          _parent: string
          _request: string
        }
        Returns: string
      }
      request_comment_people: {
        Args: { _request: string }
        Returns: {
          display_name: string
          user_id: string
        }[]
      }
      request_comment_resolve: {
        Args: { _comment: string; _resolved: boolean }
        Returns: undefined
      }
      request_decide: {
        Args: {
          _action: string
          _changes?: Json
          _expected_revision: number
          _id: string
          _missing?: string[]
          _reason: string
        }
        Returns: Json
      }
      request_escalate_overdue: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      request_owner_eligible: { Args: { _uid: string }; Returns: boolean }
      request_payload_check: {
        Args: { _item_id: string; _kind: string; _payload: Json }
        Returns: Json
      }
      request_reply_authors: {
        Args: { _request_id: string }
        Returns: {
          display_name: string
          user_id: string
        }[]
      }
      request_review_started: {
        Args: { _ids: string[] }
        Returns: {
          request_id: string
          round: number
          started_at: string
        }[]
      }
      request_sla_get: { Args: Record<PropertyKey, never>; Returns: Json }
      request_sla_save: {
        Args: {
          _committee: number
          _due_soon: number
          _in_review: number
          _submitted: number
        }
        Returns: Json
      }
      request_stage_entered_at: {
        Args: {
          _r: Omit<
            Database["public"]["Tables"]["technology_requests"]["Row"],
            Database["public"]["Tables"]["technology_requests"]["ComputedFields"]
          >
        }
        Returns: string
      }
      request_track_announce: {
        Args: {
          _r: Omit<
            Database["public"]["Tables"]["technology_requests"]["Row"],
            Database["public"]["Tables"]["technology_requests"]["ComputedFields"]
          >
          _stage: string
        }
        Returns: undefined
      }
      request_track_stage: {
        Args: {
          _r: Omit<
            Database["public"]["Tables"]["technology_requests"]["Row"],
            Database["public"]["Tables"]["technology_requests"]["ComputedFields"]
          >
        }
        Returns: string
      }
      request_update: {
        Args: { _expected_revision: number; _id: string; _payload: Json }
        Returns: Json
      }
      request_update_email_claim: { Args: { _limit?: number }; Returns: Json }
      request_update_email_enqueue: {
        Args: {
          _r: Omit<
            Database["public"]["Tables"]["technology_requests"]["Row"],
            Database["public"]["Tables"]["technology_requests"]["ComputedFields"]
          >
          _stage_key: string
          _title: string
        }
        Returns: undefined
      }
      request_withdraw: {
        Args: { _expected_revision: number; _id: string; _reason: string }
        Returns: Json
      }
      retention_prune: { Args: { _dry_run?: boolean }; Returns: Json }
      review_complete: {
        Args: { _item: string; _note: string }
        Returns: string
      }
      review_cover_for: { Args: { _uid: string }; Returns: string }
      review_cover_set: {
        Args: { _backup: string; _ends: string; _note: string; _starts: string }
        Returns: undefined
      }
      review_cycle_set: {
        Args: { _criticality: string; _days: number; _ring: string }
        Returns: undefined
      }
      review_extend: {
        Args: { _item: string; _new: string; _reason: string }
        Returns: undefined
      }
      review_notify_overdue: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      review_technology_request: {
        Args: { _decision: string; _id: string; _note: string }
        Returns: undefined
      }
      revoke_user_sessions: { Args: { _user_id: string }; Returns: number }
      ring_rank: { Args: { _ring: string }; Returns: number }
      sanitize_radar_item: { Args: { _data: Json }; Returns: Json }
      search_query_normalize: { Args: { _q: string }; Returns: string }
      search_query_storable: { Args: { _q: string }; Returns: boolean }
      security_access: { Args: Record<PropertyKey, never>; Returns: boolean }
      security_compliance_overview: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      security_event_record: {
        Args: {
          _action: string
          _category: string
          _details: string
          _ip_hash: string
          _request_id: string
          _resource: string
          _severity: string
          _source?: string
          _trust: string
          _user: string
        }
        Returns: string
      }
      security_event_source: {
        Args: { _from: string; _to: string }
        Returns: {
          action: string
          actor_email: string
          category: string
          details: string
          event_id: string
          ip_hash: string
          occurred_at: string
          request_id: string
          resource: string
          severity: string
          source: string
          trust: string
          user_id: string
        }[]
      }
      security_events_prune: { Args: { _dry_run?: boolean }; Returns: Json }
      security_events_search: {
        Args: {
          _categories?: string[]
          _event_id?: string
          _from?: string
          _limit?: number
          _offset?: number
          _q?: string
          _resource?: string
          _severities?: string[]
          _to?: string
          _user?: string
        }
        Returns: {
          action: string
          actor: string
          category: string
          details: string
          event_id: string
          ip_hash: string
          occurred_at: string
          request_id: string
          resource: string
          severity: string
          source: string
          total: number
          trust: string
          user_id: string
        }[]
      }
      security_is_viewer: { Args: { _uid: string }; Returns: boolean }
      security_mask_email: { Args: { _email: string }; Returns: string }
      security_require: { Args: Record<PropertyKey, never>; Returns: boolean }
      security_setting_keys: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      security_settings_actor: { Args: { _reason: string }; Returns: string }
      security_settings_pending: {
        Args: Record<PropertyKey, never>
        Returns: {
          base_version: string
          changes: Json
          expires_at: string
          id: string
          mine: boolean
          reason: string
          status: string
        }[]
      }
      security_settings_projection: { Args: { _v: Json }; Returns: Json }
      security_settings_request: {
        Args: { _changes: Json; _expected: string; _reason: string }
        Returns: string
      }
      security_settings_review: {
        Args: { _approve: boolean; _id: string; _reason: string }
        Returns: string
      }
      security_settings_update: {
        Args: {
          _changes: Json
          _expected: string
          _reason: string
          _review?: string
        }
        Returns: string
      }
      security_settings_validate: {
        Args: { _changes: Json }
        Returns: undefined
      }
      security_settings_weakens: {
        Args: { _new: Json; _old: Json }
        Returns: boolean
      }
      security_signup_rank: { Args: { _v: Json }; Returns: number }
      security_summary: {
        Args: { _from?: string; _to?: string }
        Returns: Json
      }
      security_viewer_set: {
        Args: { _grant: boolean; _user: string }
        Returns: undefined
      }
      security_viewers_list: {
        Args: Record<PropertyKey, never>
        Returns: {
          email: string
          granted_at: string
          user_id: string
        }[]
      }
      session_policy_ok: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      set_user_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _target: string
        }
        Returns: undefined
      }
      signup_email_allowed: {
        Args: { _confirmed: boolean; _email: string }
        Returns: boolean
      }
      stewardship_upsert: {
        Args: {
          _expected_revision: number
          _item: string
          _p: Json
          _reason: string
        }
        Returns: number
      }
      submit_technology_request: {
        Args: { _item_id: string; _kind: string; _payload: Json }
        Returns: string
      }
      team_owners_admin: {
        Args: Record<PropertyKey, never>
        Returns: {
          owner_user_id: string
          team_id: string
        }[]
      }
      team_upsert: {
        Args: { _id: string; _name: string; _owner: string }
        Returns: string
      }
      team_usage_set: {
        Args: {
          _item: string
          _note?: string
          _since?: string
          _status: string
          _team: string
        }
        Returns: undefined
      }
      team_usage_suggestions: {
        Args: Record<PropertyKey, never>
        Returns: {
          item_id: string
          legacy_name: string
          team_id: string
          team_name: string
        }[]
      }
      tech_feedback_report: { Args: { _days: number }; Returns: Json }
      tech_feedback_submit: {
        Args: {
          _browser: string
          _comment: string
          _helpful: boolean
          _item: string
          _reasons: string[]
          _user: string
        }
        Returns: string
      }
      tech_feedback_summary_plan: {
        Args: { _from: string; _to: string }
        Returns: Json
      }
      tech_feedback_summary_preview: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      tech_feedback_summary_run: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      technology_baseline_date: { Args: { _item: string }; Returns: string }
      technology_cybersecurity_set: {
        Args: { _grant: boolean; _user: string }
        Returns: undefined
      }
      technology_explicit_quadrant: {
        Args: { _quadrant: string; _uid: string }
        Returns: boolean
      }
      technology_metadata_allowed: {
        Args: { _id: string; _quadrant: string; _uid: string }
        Returns: boolean
      }
      technology_mutate_base: {
        Args: {
          _expected_revision: number
          _item: Json
          _op: string
          _reason: string
          _source?: string
        }
        Returns: Json
      }
      technology_owner_set: {
        Args: { _item: string; _owner: string }
        Returns: undefined
      }
      technology_patch: {
        Args: {
          _item: string
          _patch: Json
          _reason: string
          _revision: number
        }
        Returns: Json
      }
      technology_policy_status: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      technology_request_apply: { Args: { _id: string }; Returns: string }
      technology_review_baseline: { Args: { _item: string }; Returns: string }
      technology_security_allowed: { Args: { _uid: string }; Returns: boolean }
      technology_validate_review: {
        Args: { _completed?: string; _date: string; _item: string }
        Returns: undefined
      }
      ticket_claim_batch: {
        Args: { _limit?: number }
        Returns: {
          attempts: number
          claimed_until: string | null
          created_at: string
          event: string
          id: number
          item_id: string | null
          last_error: string | null
          next_attempt_at: string | null
          provider: string | null
          sent_at: string | null
          source_ref: string
          status: string
          status_checked_at: string | null
          summary: NonNullable<Json>
          ticket_key: string | null
          ticket_status: string | null
          ticket_url: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "ticket_queue"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      ticket_connector_save: { Args: { _p: Json }; Returns: Json }
      ticket_connector_test_result: {
        Args: { _actor: string; _error: string; _ok: boolean }
        Returns: string
      }
      ticket_discard: { Args: { _id: number }; Returns: boolean }
      ticket_record_result: {
        Args: {
          _error: string
          _id: number
          _key: string
          _ok: boolean
          _retry_seconds?: number
          _status: string
          _url: string
        }
        Returns: string
      }
      ticket_retry: { Args: { _id: number }; Returns: boolean }
      ticket_set_status: {
        Args: { _id: number; _status: string }
        Returns: undefined
      }
      ticket_status_due: {
        Args: { _limit?: number }
        Returns: {
          id: number
          provider: string
          ticket_key: string
        }[]
      }
      ticket_wants: { Args: { _event: string }; Returns: boolean }
      unmet_search_dismiss: {
        Args: { _query: string; _reason?: string }
        Returns: undefined
      }
      unmet_search_restore: { Args: { _query: string }; Returns: undefined }
      unmet_searches_report: {
        Args: {
          _days: number
          _include_dismissed?: boolean
          _show_all?: boolean
        }
        Returns: Json
      }
      usage_alias_remove: { Args: { _id: string }; Returns: undefined }
      usage_alias_save: {
        Args: { _alias: string; _ecosystem: string; _item_id: string }
        Returns: string
      }
      usage_lease_check: {
        Args: { _lease: string; _org_id: string }
        Returns: undefined
      }
      usage_norm: { Args: { _s: string }; Returns: string }
      usage_org_remove: { Args: { _id: string }; Returns: undefined }
      usage_org_save: {
        Args: { _enabled: boolean; _org: string; _token_secret: string }
        Returns: string
      }
      usage_report: { Args: Record<PropertyKey, never>; Returns: Json }
      usage_require: { Args: { _admin: boolean }; Returns: string }
      usage_scan_claim: { Args: { _lease_seconds?: number }; Returns: Json }
      usage_scan_finish: {
        Args: {
          _error: string
          _lease: string
          _org_id: string
          _seen: string[]
          _status: string
        }
        Returns: Json
      }
      usage_scan_request: { Args: { _id: string }; Returns: undefined }
      usage_scan_store_repo: {
        Args: { _findings: Json; _lease: string; _org_id: string; _repo: Json }
        Returns: number
      }
      webhook_claim_batch: {
        Args: { _limit?: number }
        Returns: {
          attempts: number
          change_event_id: number | null
          claimed_until: string | null
          created_at: string
          event: string
          from_ring: string | null
          id: number
          item_id: string
          item_snapshot: Json | null
          last_error: string | null
          reason: string | null
          request_id: string | null
          sent_at: string | null
          summary: Json | null
          to_ring: string
        }[]
        SetofOptions: {
          from: "*"
          to: "team_webhook_queue"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      webhook_retry_dead: { Args: { _queue_id: number }; Returns: number }
      webhook_wants: { Args: { _event: string }; Returns: boolean }
    }
    Enums: {
      app_role: "admin" | "user" | "editor" | "viewer"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "user", "editor", "viewer"],
    },
  },
} as const
