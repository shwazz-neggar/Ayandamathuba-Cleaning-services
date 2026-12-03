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
      agent_activity: {
        Row: {
          action: string
          agent: string
          created_at: string
          id: number
          lead_id: string | null
          level: string
          meta: Json
          summary: string
        }
        Insert: {
          action: string
          agent: string
          created_at?: string
          id?: number
          lead_id?: string | null
          level?: string
          meta?: Json
          summary: string
        }
        Update: {
          action?: string
          agent?: string
          created_at?: string
          id?: number
          lead_id?: string | null
          level?: string
          meta?: Json
          summary?: string
        }
        Relationships: []
      }
      agent_strategies: {
        Row: {
          agent: string
          created_at: string
          decided_at: string | null
          decided_by: string | null
          guidance: string
          id: string
          proposed_by: string
          rationale: string | null
          status: string
          title: string
        }
        Insert: {
          agent: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          guidance: string
          id?: string
          proposed_by?: string
          rationale?: string | null
          status?: string
          title: string
        }
        Update: {
          agent?: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          guidance?: string
          id?: string
          proposed_by?: string
          rationale?: string | null
          status?: string
          title?: string
        }
        Relationships: []
      }
      api_usage: {
        Row: {
          agent: string | null
          cost_usd: number
          created_at: string
          error: string | null
          id: number
          input_tokens: number
          ok: boolean
          operation: string
          output_tokens: number
          provider: string
        }
        Insert: {
          agent?: string | null
          cost_usd?: number
          created_at?: string
          error?: string | null
          id?: number
          input_tokens?: number
          ok?: boolean
          operation: string
          output_tokens?: number
          provider: string
        }
        Update: {
          agent?: string | null
          cost_usd?: number
          created_at?: string
          error?: string | null
          id?: number
          input_tokens?: number
          ok?: boolean
          operation?: string
          output_tokens?: number
          provider?: string
        }
        Relationships: []
      }
      approvals: {
        Row: {
          created_at: string
          decided_at: string | null
          decided_by: string | null
          id: string
          kind: string
          lead_id: string | null
          message_id: string | null
          payload: Json
          reason: string
          status: string
          title: string
        }
        Insert: {
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          id?: string
          kind: string
          lead_id?: string | null
          message_id?: string | null
          payload?: Json
          reason: string
          status?: string
          title: string
        }
        Update: {
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          id?: string
          kind?: string
          lead_id?: string | null
          message_id?: string | null
          payload?: Json
          reason?: string
          status?: string
          title?: string
        }
        Relationships: []
      }
      conversations: {
        Row: {
          assigned_agent: string
          channel: string
          contact_address: string
          created_at: string
          external_thread_id: string | null
          id: string
          last_inbound_at: string | null
          last_message_at: string | null
          lead_id: string
          status: string
        }
        Insert: {
          assigned_agent?: string
          channel: string
          contact_address: string
          created_at?: string
          external_thread_id?: string | null
          id?: string
          last_inbound_at?: string | null
          last_message_at?: string | null
          lead_id: string
          status?: string
        }
        Update: {
          assigned_agent?: string
          channel?: string
          contact_address?: string
          created_at?: string
          external_thread_id?: string | null
          id?: string
          last_inbound_at?: string | null
          last_message_at?: string | null
          lead_id?: string
          status?: string
        }
        Relationships: []
      }
      integration_status: {
        Row: {
          checked_at: string
          detail: string | null
          provider: string
          status: string
        }
        Insert: {
          checked_at?: string
          detail?: string | null
          provider: string
          status: string
        }
        Update: {
          checked_at?: string
          detail?: string | null
          provider?: string
          status?: string
        }
        Relationships: []
      }
      invoices: {
        Row: {
          amount_paid: number
          created_at: string
          currency: string
          due_date: string | null
          id: string
          issued_at: string | null
          items: Json
          lead_id: string
          number: string
          quote_id: string | null
          status: string
          total: number
        }
        Insert: {
          amount_paid?: number
          created_at?: string
          currency?: string
          due_date?: string | null
          id?: string
          issued_at?: string | null
          items: Json
          lead_id: string
          number?: string
          quote_id?: string | null
          status?: string
          total: number
        }
        Update: {
          amount_paid?: number
          created_at?: string
          currency?: string
          due_date?: string | null
          id?: string
          issued_at?: string | null
          items?: Json
          lead_id?: string
          number?: string
          quote_id?: string | null
          status?: string
          total?: number
        }
        Relationships: []
      }
      jobs: {
        Row: {
          attempts: number
          created_at: string
          dedupe_key: string | null
          finished_at: string | null
          id: string
          last_error: string | null
          locked_at: string | null
          max_attempts: number
          payload: Json
          result: Json | null
          run_at: string
          status: string
          type: string
        }
        Insert: {
          attempts?: number
          created_at?: string
          dedupe_key?: string | null
          finished_at?: string | null
          id?: string
          last_error?: string | null
          locked_at?: string | null
          max_attempts?: number
          payload?: Json
          result?: Json | null
          run_at?: string
          status?: string
          type: string
        }
        Update: {
          attempts?: number
          created_at?: string
          dedupe_key?: string | null
          finished_at?: string | null
          id?: string
          last_error?: string | null
          locked_at?: string | null
          max_attempts?: number
          payload?: Json
          result?: Json | null
          run_at?: string
          status?: string
          type?: string
        }
        Relationships: []
      }
      leads: {
        Row: {
          actual_value: number | null
          address: string | null
          assigned_agent: string
          business_name: string
          city: string | null
          contact_consent: string
          contact_name: string | null
          country: string | null
          created_at: string
          dedupe_key: string
          email: string | null
          enquiry_id: string | null
          estimated_cost: number | null
          estimated_value: number | null
          expected_profit: number | null
          facebook_url: string | null
          followup_count: number
          google_rating: number | null
          google_reviews: number | null
          id: string
          industry: string | null
          instagram_url: string | null
          last_contacted_at: string | null
          last_inbound_at: string | null
          lead_score: number | null
          lost_reason: string | null
          min_price: number | null
          needs_human: boolean
          next_followup_at: string | null
          notes: string | null
          opted_out: boolean
          opted_out_at: string | null
          phone: string | null
          price_confidence: number | null
          price_reason: string | null
          recommended_price: number | null
          recommended_service: string | null
          research_notes: string | null
          researched_at: string | null
          score_reasons: Json
          size_estimate: string | null
          source: string
          source_ref: string | null
          stage: string
          updated_at: string
          website_status: string
          website_url: string | null
          whatsapp: string | null
        }
        Insert: {
          actual_value?: number | null
          address?: string | null
          assigned_agent?: string
          business_name: string
          city?: string | null
          contact_consent?: string
          contact_name?: string | null
          country?: string | null
          created_at?: string
          dedupe_key: string
          email?: string | null
          enquiry_id?: string | null
          estimated_cost?: number | null
          estimated_value?: number | null
          expected_profit?: number | null
          facebook_url?: string | null
          followup_count?: number
          google_rating?: number | null
          google_reviews?: number | null
          id?: string
          industry?: string | null
          instagram_url?: string | null
          last_contacted_at?: string | null
          last_inbound_at?: string | null
          lead_score?: number | null
          lost_reason?: string | null
          min_price?: number | null
          needs_human?: boolean
          next_followup_at?: string | null
          notes?: string | null
          opted_out?: boolean
          opted_out_at?: string | null
          phone?: string | null
          price_confidence?: number | null
          price_reason?: string | null
          recommended_price?: number | null
          recommended_service?: string | null
          research_notes?: string | null
          researched_at?: string | null
          score_reasons?: Json
          size_estimate?: string | null
          source?: string
          source_ref?: string | null
          stage?: string
          updated_at?: string
          website_status?: string
          website_url?: string | null
          whatsapp?: string | null
        }
        Update: {
          actual_value?: number | null
          address?: string | null
          assigned_agent?: string
          business_name?: string
          city?: string | null
          contact_consent?: string
          contact_name?: string | null
          country?: string | null
          created_at?: string
          dedupe_key?: string
          email?: string | null
          enquiry_id?: string | null
          estimated_cost?: number | null
          estimated_value?: number | null
          expected_profit?: number | null
          facebook_url?: string | null
          followup_count?: number
          google_rating?: number | null
          google_reviews?: number | null
          id?: string
          industry?: string | null
          instagram_url?: string | null
          last_contacted_at?: string | null
          last_inbound_at?: string | null
          lead_score?: number | null
          lost_reason?: string | null
          min_price?: number | null
          needs_human?: boolean
          next_followup_at?: string | null
          notes?: string | null
          opted_out?: boolean
          opted_out_at?: string | null
          phone?: string | null
          price_confidence?: number | null
          price_reason?: string | null
          recommended_price?: number | null
          recommended_service?: string | null
          research_notes?: string | null
          researched_at?: string | null
          score_reasons?: Json
          size_estimate?: string | null
          source?: string
          source_ref?: string | null
          stage?: string
          updated_at?: string
          website_status?: string
          website_url?: string | null
          whatsapp?: string | null
        }
        Relationships: []
      }
      messages: {
        Row: {
          agent: string | null
          approval_reason: string | null
          body: string
          channel: string
          conversation_id: string
          created_at: string
          direction: string
          error: string | null
          external_id: string | null
          id: string
          idempotency_key: string | null
          intent: string | null
          kind: string
          lead_id: string
          meta: Json
          sent_at: string | null
          sentiment: string | null
          status: string
          subject: string | null
        }
        Insert: {
          agent?: string | null
          approval_reason?: string | null
          body: string
          channel: string
          conversation_id: string
          created_at?: string
          direction: string
          error?: string | null
          external_id?: string | null
          id?: string
          idempotency_key?: string | null
          intent?: string | null
          kind?: string
          lead_id: string
          meta?: Json
          sent_at?: string | null
          sentiment?: string | null
          status: string
          subject?: string | null
        }
        Update: {
          agent?: string | null
          approval_reason?: string | null
          body?: string
          channel?: string
          conversation_id?: string
          created_at?: string
          direction?: string
          error?: string | null
          external_id?: string | null
          id?: string
          idempotency_key?: string | null
          intent?: string | null
          kind?: string
          lead_id?: string
          meta?: Json
          sent_at?: string | null
          sentiment?: string | null
          status?: string
          subject?: string | null
        }
        Relationships: []
      }
      notifications: {
        Row: {
          body: string | null
          created_at: string
          dedupe_key: string | null
          emailed_at: string | null
          id: string
          kind: string
          lead_id: string | null
          priority: string
          read_at: string | null
          title: string
        }
        Insert: {
          body?: string | null
          created_at?: string
          dedupe_key?: string | null
          emailed_at?: string | null
          id?: string
          kind: string
          lead_id?: string | null
          priority?: string
          read_at?: string | null
          title: string
        }
        Update: {
          body?: string | null
          created_at?: string
          dedupe_key?: string | null
          emailed_at?: string | null
          id?: string
          kind?: string
          lead_id?: string | null
          priority?: string
          read_at?: string | null
          title?: string
        }
        Relationships: []
      }
      outreach_settings: {
        Row: {
          agents_active: boolean
          ai_model: string
          business_address: string | null
          currency: string
          daily_lead_target: number
          daily_outreach_limit: number
          followup_interval_days: number
          high_value_threshold: number
          hourly_cost: number
          id: number
          industries: string[]
          max_discount_pct: number
          max_followups: number
          min_lead_score: number
          min_margin_pct: number
          operating_mode: string
          owner_email: string | null
          payment_instructions: string | null
          preferred_channels: string[]
          quiet_hours_end: number
          quiet_hours_start: number
          sender_name: string
          services_to_promote: string[]
          target_cities: string[]
          target_countries: string[]
          timezone: string
          updated_at: string
          website_url: string | null
        }
        Insert: {
          agents_active?: boolean
          ai_model?: string
          business_address?: string | null
          currency?: string
          daily_lead_target?: number
          daily_outreach_limit?: number
          followup_interval_days?: number
          high_value_threshold?: number
          hourly_cost?: number
          id?: number
          industries?: string[]
          max_discount_pct?: number
          max_followups?: number
          min_lead_score?: number
          min_margin_pct?: number
          operating_mode?: string
          owner_email?: string | null
          payment_instructions?: string | null
          preferred_channels?: string[]
          quiet_hours_end?: number
          quiet_hours_start?: number
          sender_name?: string
          services_to_promote?: string[]
          target_cities?: string[]
          target_countries?: string[]
          timezone?: string
          updated_at?: string
          website_url?: string | null
        }
        Update: {
          agents_active?: boolean
          ai_model?: string
          business_address?: string | null
          currency?: string
          daily_lead_target?: number
          daily_outreach_limit?: number
          followup_interval_days?: number
          high_value_threshold?: number
          hourly_cost?: number
          id?: number
          industries?: string[]
          max_discount_pct?: number
          max_followups?: number
          min_lead_score?: number
          min_margin_pct?: number
          operating_mode?: string
          owner_email?: string | null
          payment_instructions?: string | null
          preferred_channels?: string[]
          quiet_hours_end?: number
          quiet_hours_start?: number
          sender_name?: string
          services_to_promote?: string[]
          target_cities?: string[]
          target_countries?: string[]
          timezone?: string
          updated_at?: string
          website_url?: string | null
        }
        Relationships: []
      }
      payments: {
        Row: {
          amount: number
          created_at: string
          id: string
          invoice_id: string
          method: string
          paid_at: string
          reference: string | null
          verified_by: string
        }
        Insert: {
          amount: number
          created_at?: string
          id?: string
          invoice_id: string
          method: string
          paid_at?: string
          reference?: string | null
          verified_by: string
        }
        Update: {
          amount?: number
          created_at?: string
          id?: string
          invoice_id?: string
          method?: string
          paid_at?: string
          reference?: string | null
          verified_by?: string
        }
        Relationships: []
      }
      pricing_rules: {
        Row: {
          active: boolean
          base_price: number
          description: string | null
          est_hours: number
          label: string
          min_price: number
          service_slug: string
          updated_at: string
        }
        Insert: {
          active?: boolean
          base_price: number
          description?: string | null
          est_hours: number
          label: string
          min_price: number
          service_slug: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          base_price?: number
          description?: string | null
          est_hours?: number
          label?: string
          min_price?: number
          service_slug?: string
          updated_at?: string
        }
        Relationships: []
      }
      quotes: {
        Row: {
          created_at: string
          created_by: string
          currency: string
          discount: number
          id: string
          items: Json
          lead_id: string
          notes: string | null
          number: string
          status: string
          subtotal: number
          total: number
          valid_until: string | null
        }
        Insert: {
          created_at?: string
          created_by?: string
          currency?: string
          discount?: number
          id?: string
          items: Json
          lead_id: string
          notes?: string | null
          number?: string
          status?: string
          subtotal: number
          total: number
          valid_until?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string
          currency?: string
          discount?: number
          id?: string
          items?: Json
          lead_id?: string
          notes?: string | null
          number?: string
          status?: string
          subtotal?: number
          total?: number
          valid_until?: string | null
        }
        Relationships: []
      }
      suppression_list: {
        Row: {
          address: string
          created_at: string
          lead_id: string | null
          reason: string
        }
        Insert: {
          address: string
          created_at?: string
          lead_id?: string | null
          reason: string
        }
        Update: {
          address?: string
          created_at?: string
          lead_id?: string | null
          reason?: string
        }
        Relationships: []
      }
      enquiries: {
        Row: {
          budget: string | null
          business_name: string | null
          created_at: string
          dedupe_key: string
          description: string
          desired_date: string | null
          email: string
          full_name: string
          id: string
          package: string | null
          privacy_consent: boolean
          reference: string
          requirements: string | null
          service: string
          status: string
          website_url: string | null
          whatsapp: string
        }
        Insert: {
          budget?: string | null
          business_name?: string | null
          created_at?: string
          dedupe_key: string
          description: string
          desired_date?: string | null
          email: string
          full_name: string
          id?: string
          package?: string | null
          privacy_consent?: boolean
          reference: string
          requirements?: string | null
          service: string
          status?: string
          website_url?: string | null
          whatsapp: string
        }
        Update: {
          budget?: string | null
          business_name?: string | null
          created_at?: string
          dedupe_key?: string
          description?: string
          desired_date?: string | null
          email?: string
          full_name?: string
          id?: string
          package?: string | null
          privacy_consent?: boolean
          reference?: string
          requirements?: string | null
          service?: string
          status?: string
          website_url?: string | null
          whatsapp?: string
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
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      admin_exists: { Args: never; Returns: boolean }
      claim_first_admin: { Args: never; Returns: boolean }
      claim_jobs: {
        Args: { _limit: number }
        Returns: Database["public"]["Tables"]["jobs"]["Row"][]
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      submit_enquiry: {
        Args: {
          _budget: string
          _business_name: string
          _consent: boolean
          _description: string
          _desired_date: string
          _email: string
          _full_name: string
          _package: string
          _requirements: string
          _service: string
          _website_url: string
          _whatsapp: string
        }
        Returns: string
      }
    }
    Enums: {
      app_role: "admin" | "client"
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
      app_role: ["admin", "client"],
    },
  },
} as const
