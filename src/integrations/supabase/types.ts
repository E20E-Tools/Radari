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
      ai_account_blocks: {
        Row: {
          blocked_until: string
          reason: string
          updated_at: string
          user_id: string
        }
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
      ai_budget_settings: {
        Row: {
          alert_pct: number
          breaker_cooldown_s: number
          breaker_failures: number
          breaker_open_until: string | null
          consecutive_failures: number
          id: number
          log_prompts: boolean
          max_input_chars: number
          max_output_tokens: number
          org_concurrent: number
          org_daily: number
          org_monthly: number
          org_monthly_usd: number
          timeout_ms: number
          updated_at: string
          updated_by: string | null
          user_concurrent: number
          user_daily: number
          user_monthly: number
          user_per_minute: number
          warning_thresholds: number[]
        }
        Insert: {
          alert_pct?: number
          breaker_cooldown_s?: number
          breaker_failures?: number
          breaker_open_until?: string | null
          consecutive_failures?: number
          id?: number
          log_prompts?: boolean
          max_input_chars?: number
          max_output_tokens?: number
          org_concurrent?: number
          org_daily?: number
          org_monthly?: number
          org_monthly_usd?: number
          timeout_ms?: number
          updated_at?: string
          updated_by?: string | null
          user_concurrent?: number
          user_daily?: number
          user_monthly?: number
          user_per_minute?: number
          warning_thresholds?: number[]
        }
        Update: {
          alert_pct?: number
          breaker_cooldown_s?: number
          breaker_failures?: number
          breaker_open_until?: string | null
          consecutive_failures?: number
          id?: number
          log_prompts?: boolean
          max_input_chars?: number
          max_output_tokens?: number
          org_concurrent?: number
          org_daily?: number
          org_monthly?: number
          org_monthly_usd?: number
          timeout_ms?: number
          updated_at?: string
          updated_by?: string | null
          user_concurrent?: number
          user_daily?: number
          user_monthly?: number
          user_per_minute?: number
          warning_thresholds?: number[]
        }
        Relationships: []
      }
      ai_model_prices: {
        Row: {
          input_usd_per_mtok: number
          model: string
          output_usd_per_mtok: number
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          input_usd_per_mtok: number
          model: string
          output_usd_per_mtok: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          input_usd_per_mtok?: number
          model?: string
          output_usd_per_mtok?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      ai_price_versions: {
        Row: {
          created_at: string
          created_by: string | null
          effective_at: string
          id: string
          input_usd_per_mtok: number
          model: string
          output_usd_per_mtok: number
          reason: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          effective_at: string
          id?: string
          input_usd_per_mtok: number
          model: string
          output_usd_per_mtok: number
          reason: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          effective_at?: string
          id?: string
          input_usd_per_mtok?: number
          model?: string
          output_usd_per_mtok?: number
          reason?: string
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
          content: Json
          created_at: string
          created_by: string
          id: string
          item_id: string | null
          item_status: Json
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
        Insert: {
          content: Json
          created_at?: string
          created_by: string
          id?: string
          item_id?: string | null
          item_status?: Json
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
          content?: Json
          created_at?: string
          created_by?: string
          id?: string
          item_id?: string | null
          item_status?: Json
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
          provider_host: string | null
          report: Json | null
          updated_at: string | null
          weekly_enabled: boolean
        }
        Insert: {
          id: number
          last_request?: string | null
          lease_token?: string | null
          lease_until?: string | null
          model?: string | null
          paused?: string | null
          period?: string | null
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
          cost_basis: string
          cost_hold_usd: number
          cost_usd: number | null
          error_code: string | null
          finished_at: string | null
          id: string
          input_chars: number
          kind: string
          latency_ms: number | null
          model: string | null
          output_chars: number | null
          price_in_per_mtok: number | null
          price_out_per_mtok: number | null
          price_version_id: string | null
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
        Insert: {
          call_count?: number | null
          cost_basis?: string
          cost_hold_usd?: number
          cost_usd?: number | null
          error_code?: string | null
          finished_at?: string | null
          id?: string
          input_chars?: number
          kind: string
          latency_ms?: number | null
          model?: string | null
          output_chars?: number | null
          price_in_per_mtok?: number | null
          price_out_per_mtok?: number | null
          price_version_id?: string | null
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
          cost_basis?: string
          cost_hold_usd?: number
          cost_usd?: number | null
          error_code?: string | null
          finished_at?: string | null
          id?: string
          input_chars?: number
          kind?: string
          latency_ms?: number | null
          model?: string | null
          output_chars?: number | null
          price_in_per_mtok?: number | null
          price_out_per_mtok?: number | null
          price_version_id?: string | null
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
        Relationships: [
          {
            foreignKeyName: "ai_usage_price_version_fk"
            columns: ["price_version_id"]
            isOneToOne: false
            referencedRelation: "ai_price_versions"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_usage_blocked: {
        Row: {
          code: string
          day: string
          hits: number
        }
        Insert: {
          code: string
          day: string
          hits?: number
        }
        Update: {
          code?: string
          day?: string
          hits?: number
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
      assessment_criteria: {
        Row: {
          active: boolean
          key: string
          name_ar: string
          name_en: string
          sort: number
          weight: number
        }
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
      committee_actions: {
        Row: {
          agenda_item_id: string | null
          created_at: string
          description: string
          due_date: string | null
          id: string
          meeting_id: string
          owner_member_id: string | null
          owner_name: string
          status: string
        }
        Insert: {
          agenda_item_id?: string | null
          created_at?: string
          description: string
          due_date?: string | null
          id?: string
          meeting_id: string
          owner_member_id?: string | null
          owner_name?: string
          status?: string
        }
        Update: {
          agenda_item_id?: string | null
          created_at?: string
          description?: string
          due_date?: string | null
          id?: string
          meeting_id?: string
          owner_member_id?: string | null
          owner_name?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "committee_actions_agenda_item_id_fkey"
            columns: ["agenda_item_id"]
            isOneToOne: false
            referencedRelation: "committee_agenda_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "committee_actions_meeting_id_fkey"
            columns: ["meeting_id"]
            isOneToOne: false
            referencedRelation: "committee_meetings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "committee_actions_owner_member_id_fkey"
            columns: ["owner_member_id"]
            isOneToOne: false
            referencedRelation: "committee_members"
            referencedColumns: ["id"]
          },
        ]
      }
      committee_agenda_items: {
        Row: {
          applied_at: string | null
          applied_by: string | null
          applied_change_event_id: number | null
          attachments: Json
          created_at: string
          decided_at: string | null
          decided_by: string | null
          decision: string | null
          from_ring: string | null
          id: string
          item_id: string | null
          meeting_id: string
          outcome: string | null
          override_reason: string | null
          proposal: string | null
          proposal_note: string
          proposal_quadrant: string | null
          proposal_ring: string | null
          rationale: string
          sort: number
          source_kind: string
          source_ref: string | null
          source_snapshot: Json
          target_quadrant: string | null
          title: string
          to_ring: string | null
          vote_note: string
          vote_result: string | null
        }
        Insert: {
          applied_at?: string | null
          applied_by?: string | null
          applied_change_event_id?: number | null
          attachments?: Json
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision?: string | null
          from_ring?: string | null
          id?: string
          item_id?: string | null
          meeting_id: string
          outcome?: string | null
          override_reason?: string | null
          proposal?: string | null
          proposal_note?: string
          proposal_quadrant?: string | null
          proposal_ring?: string | null
          rationale?: string
          sort?: number
          source_kind: string
          source_ref?: string | null
          source_snapshot?: Json
          target_quadrant?: string | null
          title: string
          to_ring?: string | null
          vote_note?: string
          vote_result?: string | null
        }
        Update: {
          applied_at?: string | null
          applied_by?: string | null
          applied_change_event_id?: number | null
          attachments?: Json
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision?: string | null
          from_ring?: string | null
          id?: string
          item_id?: string | null
          meeting_id?: string
          outcome?: string | null
          override_reason?: string | null
          proposal?: string | null
          proposal_note?: string
          proposal_quadrant?: string | null
          proposal_ring?: string | null
          rationale?: string
          sort?: number
          source_kind?: string
          source_ref?: string | null
          source_snapshot?: Json
          target_quadrant?: string | null
          title?: string
          to_ring?: string | null
          vote_note?: string
          vote_result?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "committee_agenda_items_meeting_id_fkey"
            columns: ["meeting_id"]
            isOneToOne: false
            referencedRelation: "committee_meetings"
            referencedColumns: ["id"]
          },
        ]
      }
      committee_attendance: {
        Row: {
          meeting_id: string
          member_id: string
          status: string
        }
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
            foreignKeyName: "committee_attendance_meeting_id_fkey"
            columns: ["meeting_id"]
            isOneToOne: false
            referencedRelation: "committee_meetings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "committee_attendance_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "committee_members"
            referencedColumns: ["id"]
          },
        ]
      }
      committee_circulations: {
        Row: {
          agenda_item_id: string
          closed_at: string | null
          closed_by: string | null
          deadline: string
          id: string
          opened_at: string
          opened_by: string | null
          status: string
        }
        Insert: {
          agenda_item_id: string
          closed_at?: string | null
          closed_by?: string | null
          deadline: string
          id?: string
          opened_at?: string
          opened_by?: string | null
          status?: string
        }
        Update: {
          agenda_item_id?: string
          closed_at?: string | null
          closed_by?: string | null
          deadline?: string
          id?: string
          opened_at?: string
          opened_by?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "committee_circulations_agenda_item_id_fkey"
            columns: ["agenda_item_id"]
            isOneToOne: false
            referencedRelation: "committee_agenda_items"
            referencedColumns: ["id"]
          },
        ]
      }
      committee_comments: {
        Row: {
          agenda_item_id: string
          author_id: string | null
          author_label: string
          body: string
          created_at: string
          id: string
        }
        Insert: {
          agenda_item_id: string
          author_id?: string | null
          author_label?: string
          body: string
          created_at?: string
          id?: string
        }
        Update: {
          agenda_item_id?: string
          author_id?: string | null
          author_label?: string
          body?: string
          created_at?: string
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "committee_comments_agenda_item_id_fkey"
            columns: ["agenda_item_id"]
            isOneToOne: false
            referencedRelation: "committee_agenda_items"
            referencedColumns: ["id"]
          },
        ]
      }
      committee_managers: {
        Row: {
          granted_at: string
          granted_by: string | null
          user_id: string
        }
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
      committee_meetings: {
        Row: {
          created_at: string
          created_by: string | null
          finalized_at: string | null
          finalized_by: string | null
          id: string
          location: string
          meets_at: string
          period_label: string
          status: string
          summary: string
          title: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          finalized_at?: string | null
          finalized_by?: string | null
          id?: string
          location?: string
          meets_at: string
          period_label?: string
          status?: string
          summary?: string
          title: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          finalized_at?: string | null
          finalized_by?: string | null
          id?: string
          location?: string
          meets_at?: string
          period_label?: string
          status?: string
          summary?: string
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      committee_members: {
        Row: {
          active: boolean
          created_at: string
          email: string
          full_name: string
          id: string
          is_sample: boolean
          job_title: string
          role: string
          updated_at: string
          updated_by: string | null
          user_id: string | null
        }
        Insert: {
          active?: boolean
          created_at?: string
          email: string
          full_name: string
          id?: string
          is_sample?: boolean
          job_title?: string
          role?: string
          updated_at?: string
          updated_by?: string | null
          user_id?: string | null
        }
        Update: {
          active?: boolean
          created_at?: string
          email?: string
          full_name?: string
          id?: string
          is_sample?: boolean
          job_title?: string
          role?: string
          updated_at?: string
          updated_by?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      committee_minutes: {
        Row: {
          body_ar: string
          body_en: string
          meeting_id: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          body_ar?: string
          body_en?: string
          meeting_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          body_ar?: string
          body_en?: string
          meeting_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "committee_minutes_meeting_id_fkey"
            columns: ["meeting_id"]
            isOneToOne: true
            referencedRelation: "committee_meetings"
            referencedColumns: ["id"]
          },
        ]
      }
      committee_pack_emails: {
        Row: {
          claimed_at: string
          meeting_id: string
          meets_on: string
          recipients: number
        }
        Insert: {
          claimed_at?: string
          meeting_id: string
          meets_on: string
          recipients?: number
        }
        Update: {
          claimed_at?: string
          meeting_id?: string
          meets_on?: string
          recipients?: number
        }
        Relationships: [
          {
            foreignKeyName: "committee_pack_emails_meeting_id_fkey"
            columns: ["meeting_id"]
            isOneToOne: false
            referencedRelation: "committee_meetings"
            referencedColumns: ["id"]
          },
        ]
      }
      committee_recusals: {
        Row: {
          agenda_item_id: string
          declared_at: string
          declared_by: string | null
          kind: string
          member_id: string
          reason: string
        }
        Insert: {
          agenda_item_id: string
          declared_at?: string
          declared_by?: string | null
          kind?: string
          member_id: string
          reason?: string
        }
        Update: {
          agenda_item_id?: string
          declared_at?: string
          declared_by?: string | null
          kind?: string
          member_id?: string
          reason?: string
        }
        Relationships: [
          {
            foreignKeyName: "committee_recusals_agenda_item_id_fkey"
            columns: ["agenda_item_id"]
            isOneToOne: false
            referencedRelation: "committee_agenda_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "committee_recusals_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "committee_members"
            referencedColumns: ["id"]
          },
        ]
      }
      committee_settings: {
        Row: {
          cadence: string
          email_released: boolean
          id: number
          majority_rule: string
          minutes_per_item: number
          notices_released: boolean
          pack_days: number
          quorum: number
          quorum_mode: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          cadence?: string
          email_released?: boolean
          id?: number
          majority_rule?: string
          minutes_per_item?: number
          notices_released?: boolean
          pack_days?: number
          quorum?: number
          quorum_mode?: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          cadence?: string
          email_released?: boolean
          id?: number
          majority_rule?: string
          minutes_per_item?: number
          notices_released?: boolean
          pack_days?: number
          quorum?: number
          quorum_mode?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      committee_votes: {
        Row: {
          agenda_item_id: string
          cast_by: string
          member_id: string
          recorded_at: string
          recorded_by: string | null
          vote: string
        }
        Insert: {
          agenda_item_id: string
          cast_by?: string
          member_id: string
          recorded_at?: string
          recorded_by?: string | null
          vote: string
        }
        Update: {
          agenda_item_id?: string
          cast_by?: string
          member_id?: string
          recorded_at?: string
          recorded_by?: string | null
          vote?: string
        }
        Relationships: [
          {
            foreignKeyName: "committee_votes_agenda_item_id_fkey"
            columns: ["agenda_item_id"]
            isOneToOne: false
            referencedRelation: "committee_agenda_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "committee_votes_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "committee_members"
            referencedColumns: ["id"]
          },
        ]
      }
      demo_snapshots: {
        Row: {
          created_at: string
          created_by: string | null
          data: Json
          id: string
          item_count: number
          note: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          data: Json
          id?: string
          item_count?: number
          note?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          data?: Json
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
          counts: Json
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
        Insert: {
          counts?: Json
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
          counts?: Json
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
      email_server_settings: {
        Row: {
          enabled: boolean
          encryption: string
          from_email: string
          from_name: string
          id: boolean
          password: string | null
          smtp_host: string
          smtp_port: number
          updated_at: string
          updated_by: string | null
          username: string
        }
        Insert: {
          enabled?: boolean
          encryption?: string
          from_email?: string
          from_name?: string
          id?: boolean
          password?: string | null
          smtp_host?: string
          smtp_port?: number
          updated_at?: string
          updated_by?: string | null
          username?: string
        }
        Update: {
          enabled?: boolean
          encryption?: string
          from_email?: string
          from_name?: string
          id?: boolean
          password?: string | null
          smtp_host?: string
          smtp_port?: number
          updated_at?: string
          updated_by?: string | null
          username?: string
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
          result: Json
        }
        Insert: {
          month: string
          ran_at?: string
          result?: Json
        }
        Update: {
          month?: string
          ran_at?: string
          result?: Json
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
      governance_policy: {
        Row: {
          allow_reopen: boolean
          allow_self_approval: boolean
          allow_static_sync_secret: boolean
          financial_default: boolean
          git_sync_mode: string
          id: boolean
          quorum: number
          sla_days: Json
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          allow_reopen?: boolean
          allow_self_approval?: boolean
          allow_static_sync_secret?: boolean
          financial_default?: boolean
          git_sync_mode?: string
          id?: boolean
          quorum?: number
          sla_days?: Json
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
          sla_days?: Json
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      integration_connectors: {
        Row: {
          config: Json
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
        Insert: {
          config?: Json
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
          config?: Json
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
      notification_outbox: {
        Row: {
          attempts: number
          created_at: string
          event_key: string
          id: number
          item_id: string | null
          kind: string
          last_error: string | null
          payload: Json
          processed_at: string | null
        }
        Insert: {
          attempts?: number
          created_at?: string
          event_key: string
          id?: number
          item_id?: string | null
          kind: string
          last_error?: string | null
          payload?: Json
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
          payload?: Json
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
          evaluation_items: Json
          feedback_items: Json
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
        Insert: {
          created_at?: string
          dedupe_key: string
          delivery?: string
          email_status?: string
          evaluation_items?: Json
          feedback_items?: Json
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
          evaluation_items?: Json
          feedback_items?: Json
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
          id: string
          is_quadrant_group: boolean
          name: string
          quadrant_id: string | null
          renamed_manually: boolean
        }
        Insert: {
          auto_created?: boolean
          created_at?: string
          created_by?: string | null
          description?: string | null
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
      radar_analytics_salt: {
        Row: {
          day: string
          salt: string
        }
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
          value: Json
        }
        Insert: {
          key: string
          updated_at?: string
          value: Json
        }
        Update: {
          key?: string
          updated_at?: string
          value?: Json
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
          data: Json
          id: string
          revision: number
          sort: number
          updated_at: string
        }
        Insert: {
          data: Json
          id: string
          revision?: number
          sort?: number
          updated_at?: string
        }
        Update: {
          data?: Json
          id?: string
          revision?: number
          sort?: number
          updated_at?: string
        }
        Relationships: []
      }
      radar_items_public: {
        Row: {
          data: Json
          id: string
          sort: number
          updated_at: string
        }
        Insert: {
          data: Json
          id: string
          sort?: number
          updated_at?: string
        }
        Update: {
          data?: Json
          id?: string
          sort?: number
          updated_at?: string
        }
        Relationships: []
      }
      radar_publication_items: {
        Row: {
          data: Json
          item_id: string
          name: string
          publication_id: string
          quadrant: string
          ring: string
        }
        Insert: {
          data: Json
          item_id: string
          name: string
          publication_id: string
          quadrant: string
          ring: string
        }
        Update: {
          data?: Json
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
          categories: Json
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
        Insert: {
          categories?: Json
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
          categories?: Json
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
          result: Json
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          idempotency_key: string
          result: Json
        }
        Update: {
          created_at?: string
          created_by?: string | null
          idempotency_key?: string
          result?: Json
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
          items: Json
          operation: string
          settings: Json | null
        }
        Insert: {
          categories?: Json | null
          created_at?: string
          created_by?: string | null
          id?: string
          item_count: number
          items: Json
          operation: string
          settings?: Json | null
        }
        Update: {
          categories?: Json | null
          created_at?: string
          created_by?: string | null
          id?: string
          item_count?: number
          items?: Json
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
      request_decisions: {
        Row: {
          action: string
          actor_id: string
          created_at: string
          details: Json
          id: number
          reason: string
          request_id: string
          round: number
          stage: string
        }
        Insert: {
          action: string
          actor_id: string
          created_at?: string
          details?: Json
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
          details?: Json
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
      request_review_marks: {
        Row: {
          request_id: string
          round: number
          started_at: string
        }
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
          detail: Json
          id: number
          item_id: string
          kind: string
          new_date: string | null
          old_date: string | null
          reason: string
        }
        Insert: {
          actor?: string | null
          created_at?: string
          detail?: Json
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
          detail?: Json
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
          filters: Json
          id: string
          name: string
          owner_id: string
          shared: boolean
          team: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          filters?: Json
          id?: string
          name: string
          owner_id?: string
          shared?: boolean
          team?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          filters?: Json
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
          changes: Json
          created_at: string
          decided_at: string | null
          decided_by: string | null
          expires_at: string
          id: string
          reason: string
          requested_by: string
          status: string
        }
        Insert: {
          applied_at?: string | null
          base_version: string
          changes: Json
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
          changes?: Json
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
          detail: Json
          id: number
          item_id: string | null
          team_id: string | null
        }
        Insert: {
          action: string
          actor?: string | null
          created_at?: string
          detail?: Json
          id?: never
          item_id?: string | null
          team_id?: string | null
        }
        Update: {
          action?: string
          actor?: string | null
          created_at?: string
          detail?: Json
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
      team_webhooks: {
        Row: {
          id: number
          slack_url: string
          teams_url: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          id?: number
          slack_url?: string
          teams_url?: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          id?: number
          slack_url?: string
          teams_url?: string
          updated_at?: string
          updated_by?: string | null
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
          payload: Json
        }
        Insert: {
          action: string
          actor_id?: string | null
          assessment_id: string
          created_at?: string
          id?: never
          payload?: Json
        }
        Update: {
          action?: string
          actor_id?: string | null
          assessment_id?: string
          created_at?: string
          id?: never
          payload?: Json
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
          evidence_links: Json
          id: string
          item_id: string
          next_review_date: string | null
          rationale: string
          status: string
          updated_at: string
          weighted_score: number | null
        }
        Insert: {
          assessor_id: string
          created_at?: string
          evidence_links?: Json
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
          evidence_links?: Json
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
          result: Json
        }
        Insert: {
          month: string
          ran_at?: string
          result?: Json
        }
        Update: {
          month?: string
          ran_at?: string
          result?: Json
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
      technology_requests: {
        Row: {
          board_required: boolean | null
          committee_outcome: string | null
          conversation: Json
          created_at: string
          decided_at: string | null
          financial_required: boolean
          id: string
          item_id: string | null
          kind: string
          payload: Json
          published_at: string | null
          published_by: string | null
          revision: number
          round: number
          stage: string
          stage_due_at: string | null
          status: string
          updated_at: string
          user_id: string
        }
        Insert: {
          board_required?: boolean | null
          committee_outcome?: string | null
          conversation?: Json
          created_at?: string
          decided_at?: string | null
          financial_required?: boolean
          id?: string
          item_id?: string | null
          kind: string
          payload: Json
          published_at?: string | null
          published_by?: string | null
          revision?: number
          round?: number
          stage?: string
          stage_due_at?: string | null
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          board_required?: boolean | null
          committee_outcome?: string | null
          conversation?: Json
          created_at?: string
          decided_at?: string | null
          financial_required?: boolean
          id?: string
          item_id?: string | null
          kind?: string
          payload?: Json
          published_at?: string | null
          published_by?: string | null
          revision?: number
          round?: number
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
          relations: Json
          replacement_id: string | null
          revision: number
          sunset_date: string | null
          updated_at: string
          updated_by: string | null
        }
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
          relations?: Json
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
          relations?: Json
          replacement_id?: string | null
          revision?: number
          sunset_date?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      user_follows: {
        Row: {
          item_ids: string[]
          updated_at: string
          user_id: string
        }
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
      active_admin_ids: { Args: never; Returns: string[] }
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
      ai_committed_spend: { Args: { _exclude: string }; Returns: number }
      ai_cost_report: {
        Args: {
          _from: string
          _grain?: string
          _limit?: number
          _model?: string
          _offset?: number
          _provider?: string
          _status?: string
          _to: string
          _user?: string
        }
        Returns: Json
      }
      ai_cost_require: { Args: never; Returns: undefined }
      ai_cost_thresholds_set: {
        Args: { _thresholds: number[] }
        Returns: undefined
      }
      ai_finish:
        | {
            Args: {
              _cost: number
              _error: string
              _id: string
              _latency: number
              _output_chars: number
              _status: string
              _tokens_in: number
              _tokens_out: number
            }
            Returns: undefined
          }
        | {
            Args: {
              _cost: number
              _error: string
              _estimated: boolean
              _id: string
              _latency: number
              _output_chars: number
              _status: string
              _tokens_in: number
              _tokens_out: number
            }
            Returns: undefined
          }
      ai_finish_observed: {
        Args: {
          _calls: number
          _cost: number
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
      ai_hold_cost: {
        Args: {
          _calls: number
          _input_chars: number
          _max_out: number
          _pin: number
          _pout: number
        }
        Returns: number
      }
      ai_hold_raise: {
        Args: { _calls: number; _id: string; _input_chars: number }
        Returns: Json
      }
      ai_price_save: {
        Args: {
          _effective: string
          _input: number
          _model: string
          _output: number
          _reason: string
        }
        Returns: string
      }
      ai_prices_list: { Args: never; Returns: Json }
      ai_release_block: { Args: { _user: string }; Returns: undefined }
      ai_save_budget: { Args: { _s: Json }; Returns: undefined }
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
      ai_trends_read: { Args: never; Returns: Json }
      ai_unpriced_models: {
        Args: { _models: string[] }
        Returns: {
          configured: boolean
          model: string
        }[]
      }
      ai_usage_policy: { Args: never; Returns: Json }
      ai_usage_summary: { Args: never; Returns: Json }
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
        Args: never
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
        Args: never
        Returns: {
          client_hash: string
          endpoint: string
          last_seen: string
          limited: number
        }[]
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
      audit_prune: { Args: never; Returns: number }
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
      comment_authors: {
        Args: { _ids: string[] }
        Returns: {
          display_name: string
          user_id: string
        }[]
      }
      committee_access: { Args: never; Returns: boolean }
      committee_action_remove: { Args: { _id: string }; Returns: undefined }
      committee_action_save: {
        Args: {
          _description: string
          _due: string
          _id: string
          _meeting: string
          _owner_member: string
          _owner_name: string
          _status: string
        }
        Returns: string
      }
      committee_action_set_status: {
        Args: { _id: string; _status: string }
        Returns: undefined
      }
      committee_action_upsert: {
        Args: {
          _description: string
          _due: string
          _id: string
          _item: string
          _meeting: string
          _owner_member: string
          _owner_name: string
          _status: string
        }
        Returns: string
      }
      committee_agenda_add: {
        Args: {
          _entry: number
          _kind: string
          _meeting: string
          _ref: string
          _title: string
        }
        Returns: string
      }
      committee_agenda_remove: { Args: { _id: string }; Returns: undefined }
      committee_agenda_reorder: {
        Args: { _ids: string[]; _meeting: string }
        Returns: undefined
      }
      committee_agenda_sources: { Args: never; Returns: Json }
      committee_apply_decision: {
        Args: { _expected_revision: number; _id: string }
        Returns: number
      }
      committee_assert_ready: { Args: never; Returns: undefined }
      committee_attendance_mark: {
        Args: { _meeting: string; _member: string; _status: string }
        Returns: undefined
      }
      committee_attendance_set: {
        Args: { _meeting: string; _member: string; _status: string }
        Returns: undefined
      }
      committee_audit: {
        Args: {
          _action: string
          _details: string
          _outcome?: string
          _target: string
        }
        Returns: undefined
      }
      committee_circulation_cancel: {
        Args: { _item: string }
        Returns: undefined
      }
      committee_circulation_open: {
        Args: { _days: number; _item: string }
        Returns: string
      }
      committee_circulation_state: { Args: { _item: string }; Returns: Json }
      committee_comment_add: {
        Args: { _body: string; _item: string }
        Returns: string
      }
      committee_decision_save: {
        Args: {
          _decision: string
          _id: string
          _quadrant: string
          _rationale: string
          _to_ring: string
          _vote_note: string
        }
        Returns: undefined
      }
      committee_email_deliverable: {
        Args: { _email: string; _is_sample: boolean }
        Returns: boolean
      }
      committee_is_manager: { Args: { _uid: string }; Returns: boolean }
      committee_item_decide: {
        Args: { _id: string; _outcome: string; _rationale: string }
        Returns: undefined
      }
      committee_item_links_set: {
        Args: { _id: string; _links: Json }
        Returns: undefined
      }
      committee_item_propose: {
        Args: {
          _id: string
          _note: string
          _proposal: string
          _quadrant: string
          _ring: string
        }
        Returns: undefined
      }
      committee_item_record_decision: {
        Args: {
          _id: string
          _outcome: string
          _override_reason: string
          _rationale: string
        }
        Returns: Json
      }
      committee_item_recusals: {
        Args: { _items: string[] }
        Returns: {
          agenda_item_id: string
          declared_at: string
          kind: string
          member_id: string
          reason: string
        }[]
      }
      committee_latest_decision: {
        Args: { _item: string }
        Returns: {
          applied: boolean
          decision: string
          from_ring: string
          meeting_title: string
          meets_at: string
          rationale: string
          target_quadrant: string
          to_ring: string
        }[]
      }
      committee_manager_set: {
        Args: { _grant: boolean; _user: string }
        Returns: undefined
      }
      committee_managers_list: {
        Args: never
        Returns: {
          email: string
          granted_at: string
          user_id: string
        }[]
      }
      committee_meeting_advance: {
        Args: { _id: string; _to: string }
        Returns: undefined
      }
      committee_meeting_create: {
        Args: {
          _location: string
          _meets_at: string
          _members: string[]
          _period: string
          _title: string
        }
        Returns: string
      }
      committee_meeting_delete: { Args: { _id: string }; Returns: undefined }
      committee_meeting_pack: { Args: { _meeting: string }; Returns: Json }
      committee_meeting_prefs_save: {
        Args: { _minutes_per_item: number; _pack_days: number }
        Returns: undefined
      }
      committee_meeting_save: {
        Args: {
          _id: string
          _location: string
          _meets_at: string
          _period: string
          _summary: string
          _title: string
        }
        Returns: string
      }
      committee_meeting_set_status: {
        Args: { _id: string; _status: string }
        Returns: undefined
      }
      committee_member_is_requester: {
        Args: { _item: string; _member: string }
        Returns: boolean
      }
      committee_member_link: {
        Args: { _member: string; _user: string }
        Returns: undefined
      }
      committee_member_recused: {
        Args: { _item: string; _member: string }
        Returns: boolean
      }
      committee_member_save: {
        Args: {
          _active: boolean
          _email: string
          _full_name: string
          _id: string
          _job_title: string
        }
        Returns: string
      }
      committee_member_upsert: {
        Args: {
          _active: boolean
          _email: string
          _full_name: string
          _id: string
          _job_title: string
          _role: string
        }
        Returns: string
      }
      committee_minutes_save: {
        Args: { _ar: string; _en: string; _meeting: string }
        Returns: string
      }
      committee_mom_send_begin: {
        Args: { _meeting: string }
        Returns: {
          active: boolean
          attendance: string
          email: string
          full_name: string
          member_id: string
        }[]
      }
      committee_mom_send_finish: {
        Args: {
          _code: string
          _meeting: string
          _ok: boolean
          _recipients: number
        }
        Returns: undefined
      }
      committee_my_ballot: { Args: never; Returns: Json }
      committee_my_member: { Args: never; Returns: string }
      committee_notify: {
        Args: { _ar: string; _en: string; _key: string; _uids: string[] }
        Returns: number
      }
      committee_pack_email_claim: {
        Args: { _now?: string }
        Returns: {
          emails: string[]
          location: string
          meeting_id: string
          meets_at: string
          title: string
        }[]
      }
      committee_present_voters: { Args: { _meeting: string }; Returns: number }
      committee_public_decision: {
        Args: { _item: string }
        Returns: {
          decided_on: string
          decision: string
          from_ring: string
          outcome: string
          to_ring: string
        }[]
      }
      committee_quorum_required: {
        Args: { _eligible: number }
        Returns: number
      }
      committee_quorum_state: {
        Args: { _item?: string; _meeting: string }
        Returns: Json
      }
      committee_recusal_can_manage: {
        Args: { _member: string }
        Returns: boolean
      }
      committee_recusal_declare: {
        Args: { _item: string; _member: string; _reason: string }
        Returns: undefined
      }
      committee_recusal_withdraw: {
        Args: { _item: string; _member: string }
        Returns: undefined
      }
      committee_reminder_run: { Args: { _now?: string }; Returns: Json }
      committee_require: { Args: never; Returns: undefined }
      committee_rules_get: { Args: never; Returns: Json }
      committee_rules_save: {
        Args: {
          _cadence: string
          _majority_rule: string
          _quorum: number
          _quorum_mode: string
        }
        Returns: undefined
      }
      committee_sample_members_remove: { Args: never; Returns: Json }
      committee_settings_save: {
        Args: { _cadence: string }
        Returns: undefined
      }
      committee_settings_update: {
        Args: { _cadence: string; _quorum: number }
        Returns: undefined
      }
      committee_valid_quadrant: { Args: { _q: string }; Returns: boolean }
      committee_vote_cast_self: {
        Args: { _item: string; _vote: string }
        Returns: undefined
      }
      committee_vote_result: { Args: { _item: string }; Returns: Json }
      committee_vote_set: {
        Args: { _item: string; _member: string; _vote: string }
        Returns: undefined
      }
      committee_voting_count: { Args: { _item?: string }; Returns: number }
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
      demo_snapshot_build: { Args: never; Returns: Json }
      demo_snapshot_capture: { Args: { _note: string }; Returns: string }
      dependency_monitor_summary: { Args: never; Returns: Json }
      dependency_scan_ingest: {
        Args: { _nonce: string; _report: Json; _sent_at: string }
        Returns: Json
      }
      editor_quadrants_set: {
        Args: { _quadrants: string[]; _user: string }
        Returns: number
      }
      evaluation_reminder_config: { Args: never; Returns: Json }
      evaluation_reminder_email_claim: { Args: never; Returns: Json }
      evaluation_reminder_plan: {
        Args: { _days: number; _today: string }
        Returns: Json
      }
      evaluation_reminder_preview: { Args: { _days?: number }; Returns: Json }
      evaluation_reminder_require_admin: { Args: never; Returns: undefined }
      evaluation_reminder_run: { Args: never; Returns: Json }
      evaluation_reminder_save: {
        Args: { _days: number; _reason: string }
        Returns: undefined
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
      feature_flags_admin: { Args: never; Returns: Json }
      feature_require: {
        Args: { _key: string; _uid?: string }
        Returns: undefined
      }
      feature_require_operation: { Args: { _key: string }; Returns: undefined }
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
        Args: never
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
      hold_compliance_report: {
        Args: never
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
      home_layout_default: { Args: never; Returns: Json }
      home_layout_read: { Args: never; Returns: Json }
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
      insights_require_admin: { Args: never; Returns: undefined }
      is_active_admin: { Args: { _user_id: string }; Returns: boolean }
      is_not_suspended: { Args: { _user_id: string }; Returns: boolean }
      is_role_holder: { Args: { _user_id: string }; Returns: boolean }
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
      log_client_signin: { Args: never; Returns: undefined }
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
        Args: { _o: Database["public"]["Tables"]["notification_outbox"]["Row"] }
        Returns: number
      }
      notify_process: {
        Args: { _o: Database["public"]["Tables"]["notification_outbox"]["Row"] }
        Returns: undefined
      }
      notify_request_owner: {
        Args: {
          _ar: string
          _en: string
          _key: string
          _r: Database["public"]["Tables"]["technology_requests"]["Row"]
        }
        Returns: undefined
      }
      notify_retry_pending: { Args: never; Returns: number }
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
      operational_health: { Args: never; Returns: Json }
      ops_access: { Args: never; Returns: boolean }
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
      ops_monitoring_prune: { Args: { _dry_run?: boolean }; Returns: Json }
      ops_monitoring_prune_preview: { Args: never; Returns: Json }
      ops_notify_admins: {
        Args: { _item: string; _key: string; _text: string }
        Returns: undefined
      }
      ops_require: { Args: never; Returns: boolean }
      ops_require_admin: { Args: never; Returns: undefined }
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
      perm_my_denied_services: { Args: never; Returns: string[] }
      perm_my_locked_technologies: { Args: never; Returns: string[] }
      perm_my_services: {
        Args: never
        Returns: {
          level: string
          service_key: string
        }[]
      }
      perm_require_admin: { Args: never; Returns: undefined }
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
      perm_sync_quadrant_groups: { Args: never; Returns: number }
      perm_sync_quadrant_groups_core: { Args: never; Returns: number }
      perm_technology_locked: {
        Args: { _item: string; _uid: string }
        Returns: boolean
      }
      r11_may_inspect: { Args: { _target: string }; Returns: boolean }
      radar_config_public: {
        Args: never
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
        Args: never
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
        Args: never
        Returns: {
          code: string
          item_id: string
          level: string
          message: string
        }[]
      }
      radar_publish: { Args: { _id: string }; Returns: Json }
      radar_refresh_public: { Args: never; Returns: number }
      radar_relations_public: {
        Args: never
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
      radar_set_current_edition: {
        Args: { _id: string; _reason: string }
        Returns: undefined
      }
      radar_set_publish_policy: {
        Args: { _approved_only: boolean }
        Returns: number
      }
      radar_sso_domain: { Args: never; Returns: string }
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
      request_sla_get: { Args: never; Returns: Json }
      request_sla_save: {
        Args: {
          _committee: number
          _due_soon: number
          _in_review: number
          _submitted: number
        }
        Returns: Json
      }
      request_track_announce: {
        Args: {
          _r: Database["public"]["Tables"]["technology_requests"]["Row"]
          _stage: string
        }
        Returns: undefined
      }
      request_track_stage: {
        Args: { _r: Database["public"]["Tables"]["technology_requests"]["Row"] }
        Returns: string
      }
      request_update: {
        Args: { _expected_revision: number; _id: string; _payload: Json }
        Returns: Json
      }
      request_update_email_claim: { Args: { _limit?: number }; Returns: Json }
      request_update_email_enqueue: {
        Args: {
          _r: Database["public"]["Tables"]["technology_requests"]["Row"]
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
      review_cycle_set: {
        Args: { _criticality: string; _days: number; _ring: string }
        Returns: undefined
      }
      review_extend: {
        Args: { _item: string; _new: string; _reason: string }
        Returns: undefined
      }
      review_notify_overdue: { Args: never; Returns: number }
      review_technology_request: {
        Args: { _decision: string; _id: string; _note: string }
        Returns: undefined
      }
      revoke_user_sessions: { Args: { _user_id: string }; Returns: number }
      ring_rank: { Args: { _ring: string }; Returns: number }
      sanitize_radar_item: { Args: { _data: Json }; Returns: Json }
      search_query_normalize: { Args: { _q: string }; Returns: string }
      search_query_storable: { Args: { _q: string }; Returns: boolean }
      security_access: { Args: never; Returns: boolean }
      security_compliance_overview: { Args: never; Returns: Json }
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
      security_require: { Args: never; Returns: boolean }
      security_setting_keys: { Args: never; Returns: string[] }
      security_settings_actor: { Args: { _reason: string }; Returns: string }
      security_settings_pending: {
        Args: never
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
        Args: never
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
        Args: never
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
        Args: never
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
      tech_feedback_summary_preview: { Args: never; Returns: Json }
      tech_feedback_summary_run: { Args: never; Returns: Json }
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
      technology_policy_status: { Args: never; Returns: Json }
      technology_request_apply: { Args: { _id: string }; Returns: string }
      technology_review_baseline: { Args: { _item: string }; Returns: string }
      technology_security_allowed: { Args: { _uid: string }; Returns: boolean }
      technology_validate_review: {
        Args: { _completed?: string; _date: string; _item: string }
        Returns: undefined
      }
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
