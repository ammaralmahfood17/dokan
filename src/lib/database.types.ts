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
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      // Hand-added 2026-12-09 with 20261209120000_phase0_money_core.sql.
      cash_rounding_profiles: {
        Row: {
          created_at: string
          id: string
          is_active: boolean
          mode: string
          name: string
          only_cash: boolean
          precision: number
          project_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          is_active?: boolean
          mode?: string
          name?: string
          only_cash?: boolean
          precision: number
          project_id: string
        }
        Update: {
          created_at?: string
          id?: string
          is_active?: boolean
          mode?: string
          name?: string
          only_cash?: boolean
          precision?: number
          project_id?: string
        }
        Relationships: []
      }
      categories: {
        Row: {
          created_at: string
          id: string
          is_active: boolean
          name: string
          name_en: string | null
          project_id: string
          sort_order: number
        }
        Insert: {
          created_at?: string
          id?: string
          is_active?: boolean
          name: string
          name_en?: string | null
          project_id: string
          sort_order?: number
        }
        Update: {
          created_at?: string
          id?: string
          is_active?: boolean
          name?: string
          name_en?: string | null
          project_id?: string
          sort_order?: number
        }
        Relationships: [
          {
            foreignKeyName: "categories_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      daily_order_counters: {
        Row: {
          counter: number
          date: string
          project_id: string
        }
        Insert: {
          counter?: number
          date?: string
          project_id: string
        }
        Update: {
          counter?: number
          date?: string
          project_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "daily_order_counters_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      impersonation_sessions: {
        Row: {
          created_at: string
          ended_at: string | null
          expires_at: string
          id: string
          super_admin_session: Json
          super_admin_user_id: string
          target_project_id: string | null
          target_session: Json
          target_user_id: string
          used_at: string | null
        }
        Insert: {
          created_at?: string
          ended_at?: string | null
          expires_at: string
          id?: string
          super_admin_session: Json
          super_admin_user_id: string
          target_project_id?: string | null
          target_session: Json
          target_user_id: string
          used_at?: string | null
        }
        Update: {
          created_at?: string
          ended_at?: string | null
          expires_at?: string
          id?: string
          super_admin_session?: Json
          super_admin_user_id?: string
          target_project_id?: string | null
          target_session?: Json
          target_user_id?: string
          used_at?: string | null
        }
        Relationships: []
      }
      ingredients: {
        Row: {
          created_at: string
          id: string
          name: string
          project_id: string
          quantity_on_hand: number
          reorder_point: number
          supplier_id: string | null
          supplier_sku: string | null
          unit: string
        }
        Insert: {
          created_at?: string
          id?: string
          name: string
          project_id: string
          quantity_on_hand?: number
          reorder_point?: number
          supplier_id?: string | null
          supplier_sku?: string | null
          unit: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          project_id?: string
          quantity_on_hand?: number
          reorder_point?: number
          supplier_id?: string | null
          supplier_sku?: string | null
          unit?: string
        }
        Relationships: [
          {
            foreignKeyName: "ingredients_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ingredients_supplier_project_fkey"
            columns: ["supplier_id", "project_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id", "project_id"]
          },
        ]
      }
      guest_push_subscriptions: {
        // Hand-written to match supabase/migrations/20261204120000_guest_push_subscriptions.sql,
        // applied to production 2026-12-05. Verified against `supabase gen types` on the live
        // schema the same day: identical columns, nullability and the two FK relationships.
        // (`npm run db:types` currently cannot run from this workstation — the CLI is provided by
        // a different node version than the active one — so the block is maintained by hand until
        // the next full regeneration.)
        Row: {
          auth: string
          created_at: string
          endpoint: string
          expires_at: string
          id: string
          order_id: string
          p256dh: string
          project_id: string
        }
        Insert: {
          auth: string
          created_at?: string
          endpoint: string
          expires_at?: string
          id?: string
          order_id: string
          p256dh: string
          project_id: string
        }
        Update: {
          auth?: string
          created_at?: string
          endpoint?: string
          expires_at?: string
          id?: string
          order_id?: string
          p256dh?: string
          project_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "guest_push_subscriptions_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "guest_push_subscriptions_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory_movements: {
        Row: {
          actor_user_id: string | null
          created_at: string
          id: string
          ingredient_id: string
          movement_type: string
          notes: string | null
          order_id: string | null
          project_id: string
          quantity_delta: number
          stock_after: number
          unit: string
        }
        Insert: {
          actor_user_id?: string | null
          created_at?: string
          id?: string
          ingredient_id: string
          movement_type: string
          notes?: string | null
          order_id?: string | null
          project_id: string
          quantity_delta: number
          stock_after: number
          unit: string
        }
        Update: {
          actor_user_id?: string | null
          created_at?: string
          id?: string
          ingredient_id?: string
          movement_type?: string
          notes?: string | null
          order_id?: string | null
          project_id?: string
          quantity_delta?: number
          stock_after?: number
          unit?: string
        }
        Relationships: [
          {
            foreignKeyName: "inventory_movements_ingredient_project_fkey"
            columns: ["ingredient_id", "project_id"]
            isOneToOne: false
            referencedRelation: "ingredients"
            referencedColumns: ["id", "project_id"]
          },
          {
            foreignKeyName: "inventory_movements_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_movements_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      onboarding_events: {
        Row: {
          created_at: string
          id: number
          project_id: string
          step: string
        }
        Insert: {
          created_at?: string
          id?: never
          project_id: string
          step: string
        }
        Update: {
          created_at?: string
          id?: never
          project_id?: string
          step?: string
        }
        Relationships: [
          {
            foreignKeyName: "onboarding_events_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      order_audit_logs: {
        Row: {
          actor_user_id: string | null
          created_at: string
          event: string
          id: string
          metadata: Json | null
          new_status: string | null
          old_status: string | null
          order_id: string
          project_id: string
        }
        Insert: {
          actor_user_id?: string | null
          created_at?: string
          event: string
          id?: string
          metadata?: Json | null
          new_status?: string | null
          old_status?: string | null
          order_id: string
          project_id: string
        }
        Update: {
          actor_user_id?: string | null
          created_at?: string
          event?: string
          id?: string
          metadata?: Json | null
          new_status?: string | null
          old_status?: string | null
          order_id?: string
          project_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "order_audit_logs_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_audit_logs_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      order_items: {
        Row: {
          addons: Json
          id: string
          notes: string | null
          order_id: string
          portion_stock_deducted: boolean
          product_id: string | null
          product_name: string
          quantity: number
          status: string
          unit_price: number
        }
        Insert: {
          addons?: Json
          id?: string
          notes?: string | null
          order_id: string
          portion_stock_deducted?: boolean
          product_id?: string | null
          product_name: string
          quantity?: number
          status?: string
          unit_price: number
        }
        Update: {
          addons?: Json
          id?: string
          notes?: string | null
          order_id?: string
          portion_stock_deducted?: boolean
          product_id?: string | null
          product_name?: string
          quantity?: number
          status?: string
          unit_price?: number
        }
        Relationships: [
          {
            foreignKeyName: "order_items_order_id_fkey1"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_items_product_id_fkey1"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      // Hand-added 2026-12-09 with 20261209120000_phase0_money_core.sql.
      // Append-only tender ledger: no UPDATE/DELETE policy exists, so read it and
      // insert it, never rewrite it.
      order_payments: {
        Row: {
          amount: number
          change: number
          created_at: string
          created_by: string | null
          id: string
          is_change: boolean
          method: string
          order_id: string
          project_id: string
          provider_ref: string | null
          tendered: number | null
        }
        Insert: {
          amount: number
          change?: number
          created_at?: string
          created_by?: string | null
          id?: string
          is_change?: boolean
          method: string
          order_id: string
          project_id: string
          provider_ref?: string | null
          tendered?: number | null
        }
        Update: {
          amount?: number
          change?: number
          created_at?: string
          created_by?: string | null
          id?: string
          is_change?: boolean
          method?: string
          order_id?: string
          project_id?: string
          provider_ref?: string | null
          tendered?: number | null
        }
        Relationships: []
      }
      // Hand-added 2026-12-09 with the pending 20261209200000_phase1_vat_invoice.sql.
      // Immutable snapshot: written by issue_invoice(), readable by members, never
      // edited or deleted (10-year retention, spec 60).
      invoices: {
        Row: {
          external_id: string | null
          fiscal_title: string
          hash: string
          id: string
          issued_at: string
          number: string
          order_id: string
          payload: Json
          project_id: string
          status: string
          // Hand-added 2026-12-09 with the pending 20261209220000_phase1b_credit_notes.sql.
          kind: string
          original_invoice_id: string | null
          reason: string | null
        }
        Insert: {
          external_id?: string | null
          fiscal_title: string
          hash: string
          id?: string
          issued_at?: string
          number: string
          order_id: string
          payload: Json
          project_id: string
          status?: string
          kind?: string
          original_invoice_id?: string | null
          reason?: string | null
        }
        Update: {
          external_id?: string | null
          fiscal_title?: string
          hash?: string
          id?: string
          issued_at?: string
          number?: string
          order_id?: string
          payload?: Json
          project_id?: string
          status?: string
          kind?: string
          original_invoice_id?: string | null
          reason?: string | null
        }
        Relationships: []
      }
      // Hand-added 2026-12-09 with the pending credit-note migration: where a future
      // NBR transmitter records each attempt. Read-only to members.
      fiscal_exports: {
        Row: {
          attempts: number
          created_at: string
          error: string | null
          external_id: string | null
          id: string
          invoice_id: string
          last_attempt_at: string | null
          project_id: string
          provider: string
          request: Json | null
          response: Json | null
          status: string
        }
        Insert: {
          attempts?: number
          created_at?: string
          error?: string | null
          external_id?: string | null
          id?: string
          invoice_id: string
          last_attempt_at?: string | null
          project_id: string
          provider?: string
          request?: Json | null
          response?: Json | null
          status?: string
        }
        Update: {
          attempts?: number
          created_at?: string
          error?: string | null
          external_id?: string | null
          id?: string
          invoice_id?: string
          last_attempt_at?: string | null
          project_id?: string
          provider?: string
          request?: Json | null
          response?: Json | null
          status?: string
        }
        Relationships: []
      }
      // Hand-added 2026-12-10 with the pending 20261210000000_phase2_kitchen_tickets.sql.
      // Phase 2b (pending 20261210120000) replaced `station` text with station_id.
      kitchen_tickets: {
        Row: {
          fired_at: string
          fired_by: string | null
          id: string
          note: string | null
          order_id: string
          project_id: string
          round: number
          served_at: string | null
          station_id: string | null
          status: string
        }
        Insert: {
          fired_at?: string
          fired_by?: string | null
          id?: string
          note?: string | null
          order_id: string
          project_id: string
          round: number
          served_at?: string | null
          station_id?: string | null
          status?: string
        }
        Update: {
          fired_at?: string
          fired_by?: string | null
          id?: string
          note?: string | null
          order_id?: string
          project_id?: string
          round?: number
          served_at?: string | null
          station_id?: string | null
          status?: string
        }
        Relationships: []
      }
      // Hand-added 2026-12-10 with the pending 20261210120000_phase2b_kitchen_stations.sql.
      kitchen_stations: {
        Row: {
          created_at: string
          id: string
          is_active: boolean
          name: string
          position: number
          project_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          is_active?: boolean
          name: string
          position?: number
          project_id: string
        }
        Update: {
          created_at?: string
          id?: string
          is_active?: boolean
          name?: string
          position?: number
          project_id?: string
        }
        Relationships: []
      }
      kitchen_ticket_items: {
        Row: {
          addons: Json
          created_at: string
          done_at: string | null
          done_by: string | null
          id: string
          name: string
          notes: string | null
          order_item_id: string | null
          project_id: string
          quantity: number
          state: string
          ticket_id: string
          void_reason: string | null
          voided_at: string | null
          voided_by: string | null
        }
        Insert: {
          addons?: Json
          created_at?: string
          done_at?: string | null
          done_by?: string | null
          id?: string
          name: string
          notes?: string | null
          order_item_id?: string | null
          project_id: string
          quantity: number
          state?: string
          ticket_id: string
          void_reason?: string | null
          voided_at?: string | null
          voided_by?: string | null
        }
        Update: {
          addons?: Json
          created_at?: string
          done_at?: string | null
          done_by?: string | null
          id?: string
          name?: string
          notes?: string | null
          order_item_id?: string | null
          project_id?: string
          quantity?: number
          state?: string
          ticket_id?: string
          void_reason?: string | null
          voided_at?: string | null
          voided_by?: string | null
        }
        Relationships: []
      }
      orders: {
        Row: {
          // Hand-added 2026-12-07 with 20261207190000_business_day_end_hour.sql:
          // stamped by trigger at insert, bucketed by the project's day_end_hour.
          business_date: string
          client_request_id: string | null
          created_at: string
          id: string
          notes: string | null
          order_number: number
          project_id: string
          service_type: string | null
          status: Database["public"]["Enums"]["order_status"]
          table_id: string | null
          total_amount: number
          // Hand-added 2026-12-09 with 20261209120000_phase0_money_core.sql:
          // total_amount stays the priced truth; these are what the till took.
          amount_paid: number
          amount_change: number
          rounding_delta: number
          // Hand-added 2026-12-09 with the pending VAT-invoice migration.
          net_amount: number | null
          vat_amount: number | null
          customer_name: string | null
          customer_vat: string | null
          customer_address: string | null
          type: Database["public"]["Enums"]["order_type"]
          session_id: string | null
          paid_at: string | null
          payment_method: string | null
          guest_id: string | null
          guest_label: string | null
          cancel_reason: string | null
          cancelled_at: string | null
          cancelled_by: string | null
          /** 'qr' | 'pos' — written by the POS route; null on historical rows. */
          source: string | null
          // Hand-added 2026-12-10 with the pending phase-3 status-board migration:
          // stamped by trigger when the order reaches 'ready', cleared if it reopens.
          ready_at: string | null
        }
        Insert: {
          business_date?: string
          client_request_id?: string | null
          created_at?: string
          id?: string
          notes?: string | null
          order_number?: number
          project_id: string
          service_type?: string | null
          status?: Database["public"]["Enums"]["order_status"]
          table_id?: string | null
          total_amount?: number
          type?: Database["public"]["Enums"]["order_type"]
          session_id?: string | null
          paid_at?: string | null
          payment_method?: string | null
          guest_id?: string | null
          guest_label?: string | null
          cancel_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          source?: string | null
          ready_at?: string | null
        }
        Update: {
          business_date?: string
          client_request_id?: string | null
          created_at?: string
          id?: string
          notes?: string | null
          order_number?: number
          project_id?: string
          service_type?: string | null
          status?: Database["public"]["Enums"]["order_status"]
          table_id?: string | null
          total_amount?: number
          type?: Database["public"]["Enums"]["order_type"]
          session_id?: string | null
          paid_at?: string | null
          payment_method?: string | null
          guest_id?: string | null
          guest_label?: string | null
          cancel_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          source?: string | null
          ready_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "orders_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_table_id_fkey"
            columns: ["table_id"]
            isOneToOne: false
            referencedRelation: "tables"
            referencedColumns: ["id"]
          },
        ]
      }
      option_groups: {
        Row: {
          created_at: string
          id: string
          max_select: number
          min_select: number
          name: string
          name_en: string | null
          product_id: string
          sort_order: number
        }
        Insert: {
          created_at?: string
          id?: string
          max_select?: number
          min_select?: number
          name: string
          name_en?: string | null
          product_id: string
          sort_order?: number
        }
        Update: {
          created_at?: string
          id?: string
          max_select?: number
          min_select?: number
          name?: string
          name_en?: string | null
          product_id?: string
          sort_order?: number
        }
        Relationships: [
          {
            foreignKeyName: "option_groups_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      option_choices: {
        Row: {
          created_at: string
          group_id: string
          id: string
          is_available: boolean
          name: string
          name_en: string | null
          price: number
          sort_order: number
        }
        Insert: {
          created_at?: string
          group_id: string
          id?: string
          is_available?: boolean
          name: string
          name_en?: string | null
          price?: number
          sort_order?: number
        }
        Update: {
          created_at?: string
          group_id?: string
          id?: string
          is_available?: boolean
          name?: string
          name_en?: string | null
          price?: number
          sort_order?: number
        }
        Relationships: [
          {
            foreignKeyName: "option_choices_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "option_groups"
            referencedColumns: ["id"]
          },
        ]
      }
      product_ingredients: {
        Row: {
          created_at: string
          id: string
          ingredient_id: string
          product_id: string
          project_id: string
          quantity_per_product: number
        }
        Insert: {
          created_at?: string
          id?: string
          ingredient_id: string
          product_id: string
          project_id: string
          quantity_per_product: number
        }
        Update: {
          created_at?: string
          id?: string
          ingredient_id?: string
          product_id?: string
          project_id?: string
          quantity_per_product?: number
        }
        Relationships: [
          {
            foreignKeyName: "product_ingredients_ingredient_project_fkey"
            columns: ["ingredient_id", "project_id"]
            isOneToOne: false
            referencedRelation: "ingredients"
            referencedColumns: ["id", "project_id"]
          },
          {
            foreignKeyName: "product_ingredients_product_project_fkey"
            columns: ["product_id", "project_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id", "project_id"]
          },
        ]
      }
      // Hand-added 2026-12-10 with the pending phase-6 loyalty migration.
      customers: {
        Row: {
          created_at: string
          id: string
          name: string | null
          phone: string
          project_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          name?: string | null
          phone: string
          project_id: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string | null
          phone?: string
          project_id?: string
        }
        Relationships: []
      }
      loyalty_events: {
        Row: {
          actor_user_id: string | null
          created_at: string
          customer_id: string
          id: string
          kind: string
          note: string | null
          order_id: string | null
          project_id: string
          stamps: number
        }
        Insert: {
          actor_user_id?: string | null
          created_at?: string
          customer_id: string
          id?: string
          kind: string
          note?: string | null
          order_id?: string | null
          project_id: string
          stamps: number
        }
        Update: {
          actor_user_id?: string | null
          created_at?: string
          customer_id?: string
          id?: string
          kind?: string
          note?: string | null
          order_id?: string | null
          project_id?: string
          stamps?: number
        }
        Relationships: []
      }
      // Hand-added 2026-12-10 with the pending 20261210210000_phase7_gifts_and_packages.sql.
      loyalty_gifts: {
        Row: {
          actor_user_id: string | null
          claimed_at: string | null
          claimed_by_customer_id: string | null
          code: string
          created_at: string
          expires_at: string
          from_customer_id: string
          id: string
          note: string | null
          project_id: string
          stamps: number
        }
        Insert: {
          actor_user_id?: string | null
          claimed_at?: string | null
          claimed_by_customer_id?: string | null
          code: string
          created_at?: string
          expires_at?: string
          from_customer_id: string
          id?: string
          note?: string | null
          project_id: string
          stamps: number
        }
        Update: {
          actor_user_id?: string | null
          claimed_at?: string | null
          claimed_by_customer_id?: string | null
          code?: string
          created_at?: string
          expires_at?: string
          from_customer_id?: string
          id?: string
          note?: string | null
          project_id?: string
          stamps?: number
        }
        Relationships: []
      }
      prepaid_packages: {
        Row: {
          created_at: string
          credits: number
          description: string | null
          id: string
          is_active: boolean
          name: string
          price: number
          project_id: string
          sort_order: number
        }
        Insert: {
          created_at?: string
          credits: number
          description?: string | null
          id?: string
          is_active?: boolean
          name: string
          price: number
          project_id: string
          sort_order?: number
        }
        Update: {
          created_at?: string
          credits?: number
          description?: string | null
          id?: string
          is_active?: boolean
          name?: string
          price?: number
          project_id?: string
          sort_order?: number
        }
        Relationships: []
      }
      prepaid_events: {
        Row: {
          actor_user_id: string | null
          amount_paid: number | null
          created_at: string
          credits: number
          customer_id: string
          id: string
          kind: string
          note: string | null
          package_id: string
          project_id: string
        }
        Insert: {
          actor_user_id?: string | null
          amount_paid?: number | null
          created_at?: string
          credits: number
          customer_id: string
          id?: string
          kind: string
          note?: string | null
          package_id: string
          project_id: string
        }
        Update: {
          actor_user_id?: string | null
          amount_paid?: number | null
          created_at?: string
          credits?: number
          customer_id?: string
          id?: string
          kind?: string
          note?: string | null
          package_id?: string
          project_id?: string
        }
        Relationships: []
      }
      // Hand-added 2026-12-10 with the pending 20261210220000_phase8_waitlist.sql.
      waitlist_entries: {
        Row: {
          called_at: string | null
          closed_by: string | null
          created_at: string
          id: string
          name: string | null
          party_size: number
          phone: string
          project_id: string
          seated_at: string | null
          status: string
          token: string
        }
        Insert: {
          called_at?: string | null
          closed_by?: string | null
          created_at?: string
          id?: string
          name?: string | null
          party_size?: number
          phone: string
          project_id: string
          seated_at?: string | null
          status?: string
          token: string
        }
        Update: {
          called_at?: string | null
          closed_by?: string | null
          created_at?: string
          id?: string
          name?: string | null
          party_size?: number
          phone?: string
          project_id?: string
          seated_at?: string | null
          status?: string
          token?: string
        }
        Relationships: []
      }
      // Hand-added 2026-12-10 with the pending 20261210230000_phase9_counter_links.sql.
      counter_links: {
        Row: {
          created_at: string
          created_by: string | null
          expires_at: string
          id: string
          label: string | null
          project_id: string
          revoked_at: string | null
          token: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          expires_at?: string
          id?: string
          label?: string | null
          project_id: string
          revoked_at?: string | null
          token: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          expires_at?: string
          id?: string
          label?: string | null
          project_id?: string
          revoked_at?: string | null
          token?: string
        }
        Relationships: []
      }
      products: {
        Row: {
          category_id: string | null
          created_at: string
          description: string | null
          id: string
          image_url: string | null
          is_available: boolean
          kitchen_station_id: string | null
          name: string
          name_en: string | null
          price: number
          project_id: string
          show_new_badge: boolean
          sort_order: number
          stock: number | null
          // Hand-added 2026-12-10 with the pending 20261210200000_storefront_brand.sql.
          // What the public dish card shows: EN description, a note, calories, allergens.
          allergens: string[]
          calories: number | null
          description_en: string | null
          extra_info: string | null
        }
        Insert: {
          category_id?: string | null
          created_at?: string
          description?: string | null
          id?: string
          image_url?: string | null
          is_available?: boolean
          kitchen_station_id?: string | null
          name: string
          name_en?: string | null
          price: number
          project_id: string
          show_new_badge?: boolean
          sort_order?: number
          stock?: number | null
          // Hand-added 2026-12-10 with the pending 20261210200000_storefront_brand.sql.
          // What the public dish card shows: EN description, a note, calories, allergens.
          allergens?: string[]
          calories?: number | null
          description_en?: string | null
          extra_info?: string | null
        }
        Update: {
          category_id?: string | null
          created_at?: string
          description?: string | null
          id?: string
          image_url?: string | null
          is_available?: boolean
          kitchen_station_id?: string | null
          name?: string
          name_en?: string | null
          price?: number
          project_id?: string
          show_new_badge?: boolean
          sort_order?: number
          stock?: number | null
          // Hand-added 2026-12-10 with the pending 20261210200000_storefront_brand.sql.
          // What the public dish card shows: EN description, a note, calories, allergens.
          allergens?: string[]
          calories?: number | null
          description_en?: string | null
          extra_info?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "products_category_id_fkey1"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "products_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      projects: {
        Row: {
          created_at: string
          created_by: string | null
          currency: string
          deleted_at: string | null
          id: string
          // Hand-added 2026-12-07 with 20261207130000_project_iban.sql (ADR 0008).
          iban: string | null
          // Hand-added 2026-12-07 with 20261207190000_business_day_end_hour.sql.
          // The hour (Asia/Bahrain) the trading day rolls over; 0 = midnight.
          day_end_hour: number
          ready_ttl_minutes: number
          // Hand-added 2026-12-06 with 20261206110000_store_accepting_orders.sql (gen types needs Docker).
          is_accepting_orders: boolean
          is_active: boolean
          logo_url: string | null
          name: string
          primary_color: string
          // Hand-added 2026-10-06 with 20261006094000_qr_reprint_flag.sql (gen types needs Docker).
          qr_reprinted_at: string | null
          slug: string
          subscription_expires_at: string
          // Hand-added 2026-12-08 with 20261208034000_platform_suspension.sql.
          suspended_at: string | null
          // Hand-added 2026-12-09 with the pending 20261209200000_phase1_vat_invoice.sql:
          // supplier identity printed on every invoice, and the rate it is issued at.
          legal_name_ar: string | null
          legal_name_en: string | null
          vat_number: string | null
          cr_number: string | null
          address_ar: string | null
          address_en: string | null
          receipt_footer_ar: string | null
          receipt_footer_en: string | null
          vat_rate: number | null
          // Hand-added 2026-12-10 with the pending 20261210200000_storefront_brand.sql.
          // The shop's cover on the public menu: tagline, hours, map, socials.
          instagram_url: string | null
          map_url: string | null
          opening_hours: string | null
          snapchat_url: string | null
          tagline: string | null
          tiktok_url: string | null
          delivery_apps: Json
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          currency?: string
          day_end_hour?: number
          ready_ttl_minutes?: number
          deleted_at?: string | null
          iban?: string | null
          id?: string
          is_accepting_orders?: boolean
          is_active?: boolean
          logo_url?: string | null
          name: string
          primary_color?: string
          qr_reprinted_at?: string | null
          slug: string
          subscription_expires_at?: string
          suspended_at?: string | null
          // Hand-added 2026-12-10 with the pending 20261210200000_storefront_brand.sql.
          // The shop's cover on the public menu: tagline, hours, map, socials.
          instagram_url?: string | null
          map_url?: string | null
          opening_hours?: string | null
          snapchat_url?: string | null
          tagline?: string | null
          tiktok_url?: string | null
          delivery_apps?: Json
        }
        Update: {
          created_at?: string
          created_by?: string | null
          currency?: string
          day_end_hour?: number
          ready_ttl_minutes?: number
          deleted_at?: string | null
          iban?: string | null
          id?: string
          is_accepting_orders?: boolean
          is_active?: boolean
          logo_url?: string | null
          name?: string
          primary_color?: string
          qr_reprinted_at?: string | null
          slug?: string
          subscription_expires_at?: string
          legal_name_ar?: string | null
          legal_name_en?: string | null
          vat_number?: string | null
          cr_number?: string | null
          address_ar?: string | null
          address_en?: string | null
          receipt_footer_ar?: string | null
          receipt_footer_en?: string | null
          vat_rate?: number | null
          suspended_at?: string | null
          // Hand-added 2026-12-10 with the pending 20261210200000_storefront_brand.sql.
          // The shop's cover on the public menu: tagline, hours, map, socials.
          instagram_url?: string | null
          map_url?: string | null
          opening_hours?: string | null
          snapchat_url?: string | null
          tagline?: string | null
          tiktok_url?: string | null
          delivery_apps?: Json
        }
        Relationships: []
      }
      push_subscriptions: {
        Row: {
          auth: string
          created_at: string
          endpoint: string
          id: string
          p256dh: string
          project_id: string
          user_agent: string | null
          user_id: string
        }
        Insert: {
          auth: string
          created_at?: string
          endpoint: string
          id?: string
          p256dh: string
          project_id: string
          user_agent?: string | null
          user_id: string
        }
        Update: {
          auth?: string
          created_at?: string
          endpoint?: string
          id?: string
          p256dh?: string
          project_id?: string
          user_agent?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "push_subscriptions_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      rate_limits: {
        Row: {
          count: number
          key: string
          reset_at: string
        }
        Insert: {
          count?: number
          key: string
          reset_at: string
        }
        Update: {
          count?: number
          key?: string
          reset_at?: string
        }
        Relationships: []
      }
      service_requests: {
        Row: {
          created_at: string
          id: string
          is_resolved: boolean
          project_id: string
          table_id: string
          type: Database["public"]["Enums"]["service_request_type"]
        }
        Insert: {
          created_at?: string
          id?: string
          is_resolved?: boolean
          project_id: string
          table_id: string
          type: Database["public"]["Enums"]["service_request_type"]
        }
        Update: {
          created_at?: string
          id?: string
          is_resolved?: boolean
          project_id?: string
          table_id?: string
          type?: Database["public"]["Enums"]["service_request_type"]
        }
        Relationships: [
          {
            foreignKeyName: "service_requests_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_requests_table_id_fkey"
            columns: ["table_id"]
            isOneToOne: false
            referencedRelation: "tables"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_members: {
        Row: {
          created_at: string
          id: string
          notify_push: boolean
          notify_telegram: boolean
          project_id: string
          role: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          notify_push?: boolean
          notify_telegram?: boolean
          project_id: string
          role: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          notify_push?: boolean
          notify_telegram?: boolean
          project_id?: string
          role?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "staff_members_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      suppliers: {
        Row: {
          contact_name: string | null
          created_at: string
          email: string | null
          id: string
          name: string
          notes: string | null
          phone: string | null
          project_id: string
        }
        Insert: {
          contact_name?: string | null
          created_at?: string
          email?: string | null
          id?: string
          name: string
          notes?: string | null
          phone?: string | null
          project_id: string
        }
        Update: {
          contact_name?: string | null
          created_at?: string
          email?: string | null
          id?: string
          name?: string
          notes?: string | null
          phone?: string | null
          project_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "suppliers_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      super_admin_audit_log: {
        Row: {
          action: string
          actor_user_id: string | null
          created_at: string
          id: string
          metadata: Json
          target_project_id: string | null
          target_user_id: string | null
        }
        Insert: {
          action: string
          actor_user_id?: string | null
          created_at?: string
          id?: string
          metadata?: Json
          target_project_id?: string | null
          target_user_id?: string | null
        }
        Update: {
          action?: string
          actor_user_id?: string | null
          created_at?: string
          id?: string
          metadata?: Json
          target_project_id?: string | null
          target_user_id?: string | null
        }
        Relationships: []
      }
      super_admins: {
        Row: {
          created_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          user_id?: string
        }
        Relationships: []
      }
      tables: {
        Row: {
          branch_id: string | null
          created_at: string
          id: string
          is_active: boolean
          number: number
          project_id: string
          qrcode: string
          slug: string
          pos_x: number | null
          pos_y: number | null
          seats: number | null
          zone: string | null
        }
        Insert: {
          branch_id?: string | null
          created_at?: string
          id?: string
          is_active?: boolean
          number: number
          project_id: string
          qrcode?: string
          slug: string
          pos_x?: number | null
          pos_y?: number | null
          seats?: number | null
          zone?: string | null
        }
        Update: {
          branch_id?: string | null
          created_at?: string
          id?: string
          is_active?: boolean
          number?: number
          project_id?: string
          qrcode?: string
          slug?: string
          pos_x?: number | null
          pos_y?: number | null
          seats?: number | null
          zone?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "tables_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      telegram_link_codes: {
        Row: {
          code: string
          created_at: string
          created_by: string | null
          expires_at: string
          id: string
          project_id: string
        }
        Insert: {
          code: string
          created_at?: string
          created_by?: string | null
          expires_at: string
          id?: string
          project_id: string
        }
        Update: {
          code?: string
          created_at?: string
          created_by?: string | null
          expires_at?: string
          id?: string
          project_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "telegram_link_codes_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      telegram_links: {
        Row: {
          chat_id: string
          created_at: string
          id: string
          kind: string
          label: string | null
          project_id: string
          user_id: string | null
        }
        Insert: {
          chat_id: string
          created_at?: string
          id?: string
          kind?: string
          label?: string | null
          project_id: string
          user_id?: string | null
        }
        Update: {
          chat_id?: string
          created_at?: string
          id?: string
          kind?: string
          label?: string | null
          project_id?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "telegram_links_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
            table_sessions: {
        Row: {
          bill_requested_at: string | null
          close_reason: string | null
          closed_at: string | null
          closed_automatically: boolean
          closed_by: string | null
          id: string
          opened_at: string
          opened_by: string | null
          project_id: string
          table_id: string
        }
        Insert: {
          bill_requested_at?: string | null
          close_reason?: string | null
          closed_at?: string | null
          closed_automatically?: boolean
          closed_by?: string | null
          id?: string
          opened_at?: string
          opened_by?: string | null
          project_id: string
          table_id: string
        }
        Update: {
          bill_requested_at?: string | null
          close_reason?: string | null
          closed_at?: string | null
          closed_automatically?: boolean
          closed_by?: string | null
          id?: string
          opened_at?: string
          opened_by?: string | null
          project_id?: string
          table_id?: string
        }
        Relationships: []
      }
      web_vitals: {
        Row: {
          bucket_at: string
          created_at: string
          id: number
          metric: string
          path: string
          value_ms: number
        }
        Insert: {
          bucket_at?: string
          created_at?: string
          id?: never
          metric: string
          path: string
          value_ms: number
        }
        Update: {
          bucket_at?: string
          created_at?: string
          id?: never
          metric?: string
          path?: string
          value_ms?: number
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      auto_close_stale_sessions: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      business_date: {
        Args: { p_project_id: string; p_ts?: string }
        Returns: string
      }
      business_day_start: {
        Args: { p_project_id: string; p_day: string }
        Returns: string
      }
      day_end_hour: {
        Args: { p_project_id: string }
        Returns: number
      }
      provision_auth_user: {
        Args: {
          p_email: string
          p_password: string
          p_full_name?: string
          p_email_confirm?: boolean
        }
        Returns: string
      }
      super_admin_analytics_rollup: {
        Args: { p_hard_cap?: number }
        Returns: {
          capped: boolean
          total_revenue: number
          total_orders: number
          by_project: { project_id: string; revenue: number; orders: number; last_active: string | null }[]
          by_day: { day: string; revenue: number; orders: number }[]
        }
      }
      cancel_order_with_reason: {
        Args: { p_order_id: string; p_expected_status: string; p_reason: string; p_caller_user_id?: string }
        Returns: { id: string; status: string; cancel_reason: string }
      }
      // Hand-added 2026-12-05 (migration 20261205220000): cancels AND records the
      // refund in one transaction. `npm run db:types` needs Docker, so it is kept
      // beside its sibling by hand, like resolve_table_by_token and friends.
      cancel_and_refund_order: {
        Args: {
          p_order_id: string
          p_expected_status: string
          p_reason: string
          p_refund_method: string
          p_caller_user_id?: string
        }
        Returns: {
          cancelled: boolean
          refunded: boolean
          amount?: number
          refund_id?: string
        }
      }
      close_business_day: {
        Args: { p_project_id: string; p_caller_user_id?: string; p_business_day?: string | null }
        Returns: {
          cash_total: number
          benefitpay_total: number
          unspecified_total?: number
          business_day?: string
          already_closed?: boolean
          cancelled_count: number
          unpaid_total: number
          net_total: number
          tables_closed: number
          refunded_total?: number
          refunded_count?: number
          refunded_cash_total?: number
          refunded_benefitpay_total?: number
          net_collected?: number
        }
      }
      // Hand-added 2026-12-10 with the pending phase-4b split migration.
      // Hand-added 2026-12-10 with the pending phase-6 loyalty migration.
      loyalty_add_stamp: {
        Args: { p_project_id: string; p_phone: string; p_name?: string | null; p_caller_user_id?: string | null }
        Returns: Json
      }
      // Hand-added 2026-12-10 with the pending 20261210210000_phase7_gifts_and_packages.sql.
      loyalty_gift_create: {
        Args: {
          p_caller_user_id?: string | null
          p_note?: string | null
          p_phone: string
          p_project_id: string
          p_stamps?: number
        }
        Returns: Json
      }
      loyalty_gift_claim: {
        Args: {
          p_caller_user_id?: string | null
          p_code: string
          p_phone: string
          p_project_id: string
        }
        Returns: Json
      }
      prepaid_sell: {
        Args: {
          p_caller_user_id?: string | null
          p_note?: string | null
          p_package_id: string
          p_phone: string
          p_project_id: string
        }
        Returns: Json
      }
      prepaid_redeem: {
        Args: {
          p_caller_user_id?: string | null
          p_note?: string | null
          p_package_id: string
          p_phone: string
          p_project_id: string
        }
        Returns: Json
      }
      // Hand-added 2026-12-10 with the pending 20261210220000_phase8_waitlist.sql.
      waitlist_join: {
        Args: { p_name?: string | null; p_party_size?: number; p_phone: string; p_slug: string }
        Returns: Json
      }
      waitlist_status: {
        Args: { p_token: string }
        Returns: Json
      }
      waitlist_leave: {
        Args: { p_token: string }
        Returns: Json
      }
      waitlist_advance: {
        Args: { p_action: string; p_caller_user_id?: string | null; p_entry_id: string }
        Returns: Json
      }
      // Hand-added 2026-12-10 with the pending 20261210230000_phase9_counter_links.sql.
      counter_link_create: {
        Args: { p_caller_user_id?: string | null; p_days?: number; p_label?: string | null; p_project_id: string }
        Returns: Json
      }
      counter_link_revoke: {
        Args: { p_caller_user_id?: string | null; p_link_id: string }
        Returns: Json
      }
      counter_link_resolve: {
        Args: { p_token: string }
        Returns: Json
      }
      counter_stamp: {
        Args: { p_name?: string | null; p_phone: string; p_token: string }
        Returns: Json
      }
      loyalty_redeem: {
        Args: { p_project_id: string; p_phone: string; p_note?: string | null; p_caller_user_id?: string | null }
        Returns: Json
      }
      split_order: {
        Args: { p_order_id: string; p_items: Json; p_caller_user_id?: string | null }
        Returns: Json
      }
      modify_order_items: {
        Args: { p_order_id: string; p_items: Json; p_caller_user_id?: string }
        Returns: { id: string; total_amount: number; old_total: number; payment_owed: number }
      }
      close_table_session: {
        Args: { p_session_id: string; p_reason?: string | null; p_force?: boolean }
        Returns: Json
      }
      collect_table_session: {
        Args: { p_session_id: string; p_payment_method?: string | null }
        Returns: Json
      }
      mark_order_paid: {
        Args: { p_order_id: string; p_payment_method?: string | null }
        Returns: Json
      }
      // Hand-added 2026-12-09 with the pending VAT-invoice migration.
      issue_invoice: {
        Args: { p_order_id: string }
        Returns: string
      }
      issue_credit_note: {
        Args: { p_order_id: string; p_reason?: string | null }
        Returns: string
      }
      fire_kitchen_ticket: {
        Args: { p_order_id: string; p_note?: string | null }
        // Phase 2b: one ticket per station in the round.
        Returns: string[]
      }
      bump_kitchen_ticket_item: {
        Args: { p_ticket_item_id: string }
        Returns: string
      }
      unbump_kitchen_ticket_item: {
        Args: { p_ticket_item_id: string }
        Returns: string
      }
      void_kitchen_ticket_item: {
        Args: { p_ticket_item_id: string; p_reason?: string | null }
        Returns: string
      }
      // Hand-added 2026-12-09 with the PENDING 20261209150000_phase0_split_tender.sql:
      // regenerate with `supabase gen types` once it is applied to production.
      settle_order_payments: {
        Args: { p_order_id: string; p_payments: Json; p_rounding_delta?: number }
        Returns: Json
      }
      ensure_table_session: {
        Args: { p_project_id: string; p_table_id: string; p_opened_at?: string }
        Returns: string
      }
      table_board: {
        Args: { p_project_id: string }
        Returns: {
          table_id: string
          number: number
          slug: string
          zone: string | null
          seats: number | null
          is_active: boolean
          session_id: string | null
          opened_at: string | null
          bill_requested_at: string | null
          orders_count: number
          active_orders: number
          total_amount: number
          paid_amount: number
          unpaid_amount: number
        }[]
      }
      advance_order_status: {
        Args: {
          p_caller_user_id?: string
          p_expected_status: string
          p_new_status: string
          p_order_id: string
        }
        Returns: Json
      }
      adjust_ingredient_stock: {
        Args: {
          p_ingredient_id: string
          p_movement_type: string
          p_notes?: string | null
          p_quantity: number
        }
        Returns: Json
      }
      create_order_transactional: {
        Args: {
          p_caller_user_id?: string
          p_client_request_id?: string | null
          p_items: Json
          p_notes?: string | null
          p_order_number: number
          p_project_id: string
          p_status: string
          p_table_id?: string
          p_total_amount: number
          p_type: string
        }
        Returns: Json
      }
      replace_product_recipe: {
        Args: { p_lines: Json; p_product_id: string }
        Returns: Json
      }
      expire_subscriptions: { Args: never; Returns: number }
      // Hand-added 2026-10-14: the super-admin project creator resolves the owner by
      // email through this service_role-only function instead of scanning 1000 Auth
      // users (migration 20261014100000). `npm run db:types` needs Docker, so it is
      // added by hand here, exactly like resolve_table_by_token above.
      find_user_id_by_email: {
        Args: { p_email: string }
        Returns: string | null
      }
      generate_basic_slug: { Args: { input: string }; Returns: string }
      has_project_role: {
        Args: { p_project_id: string; p_roles: string[] }
        Returns: boolean
      }
      has_project_role_for: {
        Args: { p_project_id: string; p_roles: string[]; p_user_id: string }
        Returns: boolean
      }
      is_project_member: { Args: { p_project_id: string }; Returns: boolean }
      is_project_member_for: {
        Args: { p_project_id: string; p_user_id: string }
        Returns: boolean
      }
      is_project_owner: { Args: { p_project_id: string }; Returns: boolean }
      is_project_publicly_available: {
        Args: { p_slug: string }
        Returns: boolean
      }
      is_super_admin: { Args: never; Returns: boolean }
      next_order_number: {
        Args: { p_caller_user_id?: string; p_project_id: string }
        Returns: number
      }
      onboard_project_transactional: {
        Args: {
          p_created_by: string
          p_currency: string
          p_name: string
          p_primary_color: string
          p_slug: string
        }
        Returns: Json
      }
      project_has_no_members: {
        Args: { p_project_id: string }
        Returns: boolean
      }
      rate_limit_check: {
        Args: {
          p_caller_user_id?: string
          p_key: string
          p_limit: number
          p_project_id?: string
          p_window_ms: number
        }
        Returns: Json
      }
      record_payment_and_renew: {
        Args: {
          p_amount: number
          p_caller_id?: string
          p_client_request_id?: string | null
          p_days?: number
          p_method: string
          p_notes?: string | null
          p_project_id: string
          p_receipt?: string | null
        }
        Returns: string
      }
      renew_subscription: {
        Args: {
          p_caller_user_id?: string
          p_days?: number
          p_project_id: string
        }
        Returns: string
      }
      // Hand-added 2026-10-06 (audit remediation): `supabase gen types --db-url` also needs
      // Docker, which is unavailable on this host, and the migration that created this
      // function (20261006090000_table_scan_token.sql) post-dates the last generation.
      // A `npm run db:types` run from a machine with Docker emits this same entry.
      resolve_table_by_token: {
        Args: { p_project_slug: string; p_table_token: string }
        Returns: Json
      }
      super_admin_archive_project: {
        Args: { p_caller_user_id?: string; p_project_id: string }
        Returns: boolean
      }
      super_admin_deactivate_project: {
        Args: { p_caller_user_id?: string; p_project_id: string }
        Returns: boolean
      }
      super_admin_hard_delete_project: {
        Args: {
          p_caller_user_id?: string
          p_confirm_name: string
          p_project_id: string
          p_reason: string
        }
        Returns: boolean
      }
      unaccent: { Args: { "": string }; Returns: string }
      // Hand-added 2026-10-13 (architecture review, finding P0): the product save path moved
      // from ten un-transacted statements in the modal to this one RPC. The generator needs
      // Docker (`npm run db:types`), unavailable on this host; a run elsewhere emits the
      // same entry. Migration: 20261013120000_upsert_product_with_options.sql.
      upsert_product_with_options: {
        Args: {
          p_category_id: string | null
          p_description: string | null
          p_groups: Json
          p_image_url: string | null
          p_is_available: boolean
          p_name: string
          p_name_en: string | null
          p_price: number
          p_product_id: string | null
          p_project_id: string
          p_stock: number | null
          p_stock_expected?: number | null
          p_show_new_badge?: boolean
        }
        Returns: Json
      }
    }
    Enums: {
      app_role: "super_admin" | "owner" | "manager" | "staff"
      notification_type: "call_staff" | "bill_request" | "new_order" | "system"
      order_status:
        | "pending"
        | "preparing"
        | "ready"
        | "delivered"
        | "cancelled"
      order_type: "dinein" | "walkin" | "drivethru"
      service_request_type: "waiter" | "bill"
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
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
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals}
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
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
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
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
      app_role: ["super_admin", "owner", "manager", "staff"],
      notification_type: ["call_staff", "bill_request", "new_order", "system"],
      order_status: ["pending", "preparing", "ready", "delivered", "cancelled"],
      order_type: ["dinein", "walkin", "drivethru"],
      service_request_type: ["waiter", "bill"],
    },
  },
} as const