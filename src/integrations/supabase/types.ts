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
    PostgrestVersion: "13.0.5"
  }
  public: {
    Tables: {
      chat_privacy: {
        Row: { user_a: string; user_b: string; no_screenshots: boolean; updated_by: string | null; updated_at: string }
        Insert: { user_a: string; user_b: string; no_screenshots?: boolean; updated_by?: string | null; updated_at?: string }
        Update: { user_a?: string; user_b?: string; no_screenshots?: boolean; updated_by?: string | null; updated_at?: string }
        Relationships: []
      }
      live_locations: {
        Row: {
          id: string
          user_id: string
          shared_with: string
          lat: number
          lng: number
          accuracy: number | null
          started_at: string
          updated_at: string
          expires_at: string
          stopped: boolean
        }
        Insert: {
          id?: string
          user_id: string
          shared_with: string
          lat: number
          lng: number
          accuracy?: number | null
          started_at?: string
          updated_at?: string
          expires_at: string
          stopped?: boolean
        }
        Update: {
          id?: string
          user_id?: string
          shared_with?: string
          lat?: number
          lng?: number
          accuracy?: number | null
          started_at?: string
          updated_at?: string
          expires_at?: string
          stopped?: boolean
        }
        Relationships: []
      }
      ad_campaigns: {
        Row: {
          budget_credits: number
          clicks: number
          content: string
          created_at: string
          cta_text: string
          end_date: string | null
          id: string
          image_url: string | null
          impressions: number
          link_url: string | null
          spent_credits: number
          start_date: string | null
          status: string
          target_gender: string | null
          target_location: string | null
          target_max_age: number | null
          target_min_age: number | null
          title: string
          updated_at: string
          user_id: string
        }
        Insert: {
          budget_credits?: number
          clicks?: number
          content: string
          created_at?: string
          cta_text?: string
          end_date?: string | null
          id?: string
          image_url?: string | null
          impressions?: number
          link_url?: string | null
          spent_credits?: number
          start_date?: string | null
          status?: string
          target_gender?: string | null
          target_location?: string | null
          target_max_age?: number | null
          target_min_age?: number | null
          title: string
          updated_at?: string
          user_id: string
        }
        Update: {
          budget_credits?: number
          clicks?: number
          content?: string
          created_at?: string
          cta_text?: string
          end_date?: string | null
          id?: string
          image_url?: string | null
          impressions?: number
          link_url?: string | null
          spent_credits?: number
          start_date?: string | null
          status?: string
          target_gender?: string | null
          target_location?: string | null
          target_max_age?: number | null
          target_min_age?: number | null
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      ad_clicks: {
        Row: {
          campaign_id: string
          created_at: string
          id: string
          user_id: string | null
        }
        Insert: {
          campaign_id: string
          created_at?: string
          id?: string
          user_id?: string | null
        }
        Update: {
          campaign_id?: string
          created_at?: string
          id?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ad_clicks_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "ad_campaigns"
            referencedColumns: ["id"]
          },
        ]
      }
      ad_credits: {
        Row: {
          balance: number
          created_at: string
          id: string
          total_purchased: number
          updated_at: string
          user_id: string
        }
        Insert: {
          balance?: number
          created_at?: string
          id?: string
          total_purchased?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          balance?: number
          created_at?: string
          id?: string
          total_purchased?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      ad_impressions: {
        Row: {
          campaign_id: string
          created_at: string
          id: string
          user_id: string | null
        }
        Insert: {
          campaign_id: string
          created_at?: string
          id?: string
          user_id?: string | null
        }
        Update: {
          campaign_id?: string
          created_at?: string
          id?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ad_impressions_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "ad_campaigns"
            referencedColumns: ["id"]
          },
        ]
      }
      album_photos: {
        Row: {
          album_id: string
          caption: string | null
          created_at: string | null
          id: string
          image_url: string
        }
        Insert: {
          album_id: string
          caption?: string | null
          created_at?: string | null
          id?: string
          image_url: string
        }
        Update: {
          album_id?: string
          caption?: string | null
          created_at?: string | null
          id?: string
          image_url?: string
        }
        Relationships: [
          {
            foreignKeyName: "album_photos_album_id_fkey"
            columns: ["album_id"]
            isOneToOne: false
            referencedRelation: "albums"
            referencedColumns: ["id"]
          },
        ]
      }
      albums: {
        Row: {
          created_at: string | null
          description: string | null
          id: string
          name: string
          user_id: string
        }
        Insert: {
          created_at?: string | null
          description?: string | null
          id?: string
          name: string
          user_id: string
        }
        Update: {
          created_at?: string | null
          description?: string | null
          id?: string
          name?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "albums_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      anonymous_questions: {
        Row: {
          answer: string | null
          answered_at: string | null
          created_at: string
          id: string
          is_public: boolean
          profile_id: string
          question: string
        }
        Insert: {
          answer?: string | null
          answered_at?: string | null
          created_at?: string
          id?: string
          is_public?: boolean
          profile_id: string
          question: string
        }
        Update: {
          answer?: string | null
          answered_at?: string | null
          created_at?: string
          id?: string
          is_public?: boolean
          profile_id?: string
          question?: string
        }
        Relationships: [
          {
            foreignKeyName: "anonymous_questions_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      blocks: {
        Row: {
          blocked_id: string
          blocker_id: string
          created_at: string | null
          id: string
        }
        Insert: {
          blocked_id: string
          blocker_id: string
          created_at?: string | null
          id?: string
        }
        Update: {
          blocked_id?: string
          blocker_id?: string
          created_at?: string | null
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "blocks_blocked_id_fkey"
            columns: ["blocked_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "blocks_blocker_id_fkey"
            columns: ["blocker_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      chat_preferences: {
        Row: {
          created_at: string
          disappearing_minutes: number | null
          id: string
          other_user_id: string
          theme: string
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          disappearing_minutes?: number | null
          id?: string
          other_user_id: string
          theme?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          disappearing_minutes?: number | null
          id?: string
          other_user_id?: string
          theme?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "chat_preferences_other_user_id_fkey"
            columns: ["other_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chat_preferences_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      chat_mutes: {
        Row: {
          created_at: string
          other_id: string
          until: string | null
          user_id: string
        }
        Insert: {
          created_at?: string
          other_id: string
          until?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          other_id?: string
          until?: string | null
          user_id?: string
        }
        Relationships: []
      }
      media_views: {
        Row: {
          completed: boolean
          created_at: string
          id: number
          item_id: string
          kind: string
          rewatched: boolean
          seconds: number
          skipped: boolean
          user_id: string
        }
        Insert: {
          completed?: boolean
          created_at?: string
          id?: number
          item_id: string
          kind: string
          rewatched?: boolean
          seconds?: number
          skipped?: boolean
          user_id: string
        }
        Update: {
          completed?: boolean
          created_at?: string
          id?: number
          item_id?: string
          kind?: string
          rewatched?: boolean
          seconds?: number
          skipped?: boolean
          user_id?: string
        }
        Relationships: []
      }
      not_interested: {
        Row: {
          created_at: string
          kind: string
          user_id: string
          value: string
        }
        Insert: {
          created_at?: string
          kind: string
          user_id: string
          value: string
        }
        Update: {
          created_at?: string
          kind?: string
          user_id?: string
          value?: string
        }
        Relationships: []
      }
      comments: {
        Row: {
          content: string
          created_at: string | null
          edited_at: string | null
          id: string
          parent_id: string | null
          post_id: string
          user_id: string
        }
        Insert: {
          content: string
          created_at?: string | null
          edited_at?: string | null
          id?: string
          parent_id?: string | null
          post_id: string
          user_id: string
        }
        Update: {
          content?: string
          created_at?: string | null
          edited_at?: string | null
          id?: string
          parent_id?: string | null
          post_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "comments_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "comments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comments_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comments_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      creator_subscriptions: {
        Row: {
          creator_id: string
          expires_at: string | null
          id: string
          started_at: string
          status: string
          subscriber_id: string
          tier_id: string
        }
        Insert: {
          creator_id: string
          expires_at?: string | null
          id?: string
          started_at?: string
          status?: string
          subscriber_id: string
          tier_id: string
        }
        Update: {
          creator_id?: string
          expires_at?: string | null
          id?: string
          started_at?: string
          status?: string
          subscriber_id?: string
          tier_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "creator_subscriptions_tier_id_fkey"
            columns: ["tier_id"]
            isOneToOne: false
            referencedRelation: "creator_tiers"
            referencedColumns: ["id"]
          },
        ]
      }
      creator_tiers: {
        Row: {
          created_at: string
          creator_id: string
          description: string | null
          id: string
          name: string
          price_credits: number
          tier: Database["public"]["Enums"]["subscription_tier"]
        }
        Insert: {
          created_at?: string
          creator_id: string
          description?: string | null
          id?: string
          name: string
          price_credits?: number
          tier: Database["public"]["Enums"]["subscription_tier"]
        }
        Update: {
          created_at?: string
          creator_id?: string
          description?: string | null
          id?: string
          name?: string
          price_credits?: number
          tier?: Database["public"]["Enums"]["subscription_tier"]
        }
        Relationships: []
      }
      credit_transactions: {
        Row: {
          amount: number
          created_at: string
          description: string | null
          id: string
          type: string
          user_id: string
        }
        Insert: {
          amount: number
          created_at?: string
          description?: string | null
          id?: string
          type: string
          user_id: string
        }
        Update: {
          amount?: number
          created_at?: string
          description?: string | null
          id?: string
          type?: string
          user_id?: string
        }
        Relationships: []
      }
      event_rsvps: {
        Row: {
          created_at: string
          event_id: string
          id: string
          status: string
          user_id: string
        }
        Insert: {
          created_at?: string
          event_id: string
          id?: string
          status: string
          user_id: string
        }
        Update: {
          created_at?: string
          event_id?: string
          id?: string
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "event_rsvps_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "event_rsvps_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      events: {
        Row: {
          cover_image: string | null
          created_at: string
          created_by: string
          description: string | null
          end_date: string | null
          group_id: string | null
          id: string
          location: string | null
          name: string
          start_date: string
        }
        Insert: {
          cover_image?: string | null
          created_at?: string
          created_by: string
          description?: string | null
          end_date?: string | null
          group_id?: string | null
          id?: string
          location?: string | null
          name: string
          start_date: string
        }
        Update: {
          cover_image?: string | null
          created_at?: string
          created_by?: string
          description?: string | null
          end_date?: string | null
          group_id?: string | null
          id?: string
          location?: string | null
          name?: string
          start_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "events_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "events_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
        ]
      }
      friendships: {
        Row: {
          created_at: string | null
          friend_id: string
          id: string
          status: string
          updated_at: string | null
          user_id: string
        }
        Insert: {
          created_at?: string | null
          friend_id: string
          id?: string
          status: string
          updated_at?: string | null
          user_id: string
        }
        Update: {
          created_at?: string | null
          friend_id?: string
          id?: string
          status?: string
          updated_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "friendships_friend_id_fkey"
            columns: ["friend_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "friendships_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      group_invites: {
        Row: {
          created_at: string
          group_id: string
          id: string
          invited_by: string
          user_id: string
        }
        Insert: {
          created_at?: string
          group_id: string
          id?: string
          invited_by: string
          user_id: string
        }
        Update: {
          created_at?: string
          group_id?: string
          id?: string
          invited_by?: string
          user_id?: string
        }
        Relationships: []
      }
      group_join_requests: {
        Row: {
          created_at: string
          group_id: string
          id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          group_id: string
          id?: string
          user_id: string
        }
        Update: {
          created_at?: string
          group_id?: string
          id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "group_join_requests_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
        ]
      }
      group_members: {
        Row: {
          last_read_at: string | null
          muted_until: string | null
          posts_seen_at: string
          group_id: string
          id: string
          joined_at: string
          role: string
          user_id: string
        }
        Insert: {
          last_read_at?: string | null
          muted_until?: string | null
          posts_seen_at?: string
          group_id: string
          id?: string
          joined_at?: string
          role?: string
          user_id: string
        }
        Update: {
          last_read_at?: string | null
          muted_until?: string | null
          posts_seen_at?: string
          group_id?: string
          id?: string
          joined_at?: string
          role?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "group_members_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
        ]
      }
      group_message_reactions: {
        Row: {
          created_at: string
          id: string
          message_id: string
          reaction_type: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          message_id: string
          reaction_type: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          message_id?: string
          reaction_type?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "group_message_reactions_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "group_messages"
            referencedColumns: ["id"]
          },
        ]
      }
      group_messages: {
        Row: {
          file: Json | null
          poll: Json | null
          event: Json | null
          mentions: string[] | null
          content: string
          created_at: string
          edited_at: string | null
          forwarded: boolean
          group_id: string
          id: string
          image_url: string | null
          reply_to: string | null
          user_id: string
        }
        Insert: {
          file?: Json | null
          poll?: Json | null
          event?: Json | null
          mentions?: string[] | null
          content: string
          created_at?: string
          edited_at?: string | null
          forwarded?: boolean
          group_id: string
          id?: string
          image_url?: string | null
          reply_to?: string | null
          user_id: string
        }
        Update: {
          file?: Json | null
          poll?: Json | null
          event?: Json | null
          mentions?: string[] | null
          content?: string
          created_at?: string
          edited_at?: string | null
          forwarded?: boolean
          group_id?: string
          id?: string
          image_url?: string | null
          reply_to?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "group_messages_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_messages_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      group_posts: {
        Row: {
          status: string
          pinned_at: string | null
          content: string
          created_at: string
          group_id: string
          id: string
          image_url: string | null
          user_id: string
        }
        Insert: {
          status?: string
          pinned_at?: string | null
          content: string
          created_at?: string
          group_id: string
          id?: string
          image_url?: string | null
          user_id: string
        }
        Update: {
          status?: string
          pinned_at?: string | null
          content?: string
          created_at?: string
          group_id?: string
          id?: string
          image_url?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "group_posts_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
        ]
      }
      groups: {
        Row: {
          who_can_post: string
          approve_posts: boolean
          category: string | null
          is_private: boolean
          created_at: string
          created_by: string
          description: string | null
          id: string
          image_url: string | null
          is_chat: boolean
          name: string
          updated_at: string
        }
        Insert: {
          who_can_post?: string
          approve_posts?: boolean
          category?: string | null
          is_private?: boolean
          created_at?: string
          created_by: string
          description?: string | null
          id?: string
          image_url?: string | null
          is_chat?: boolean
          name: string
          updated_at?: string
        }
        Update: {
          who_can_post?: string
          approve_posts?: boolean
          category?: string | null
          is_private?: boolean
          created_at?: string
          created_by?: string
          description?: string | null
          id?: string
          image_url?: string | null
          is_chat?: boolean
          name?: string
          updated_at?: string
        }
        Relationships: []
      }
      likes: {
        Row: {
          created_at: string | null
          id: string
          post_id: string
          user_id: string
        }
        Insert: {
          created_at?: string | null
          id?: string
          post_id: string
          user_id: string
        }
        Update: {
          created_at?: string | null
          id?: string
          post_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "likes_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "likes_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      login_streaks: {
        Row: {
          current_streak: number
          id: string
          last_login_date: string
          longest_streak: number
          updated_at: string
          user_id: string
        }
        Insert: {
          current_streak?: number
          id?: string
          last_login_date?: string
          longest_streak?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          current_streak?: number
          id?: string
          last_login_date?: string
          longest_streak?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "login_streaks_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      marketplace_listings: {
        Row: {
          category: string
          condition: string
          created_at: string
          description: string | null
          id: string
          image_urls: string[] | null
          location: string | null
          price: number
          status: string
          title: string
          updated_at: string
          user_id: string
        }
        Insert: {
          category?: string
          condition?: string
          created_at?: string
          description?: string | null
          id?: string
          image_urls?: string[] | null
          location?: string | null
          price: number
          status?: string
          title: string
          updated_at?: string
          user_id: string
        }
        Update: {
          category?: string
          condition?: string
          created_at?: string
          description?: string | null
          id?: string
          image_urls?: string[] | null
          location?: string | null
          price?: number
          status?: string
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "marketplace_listings_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      message_votes: {
        Row: { message_id: string; user_id: string; option: number; created_at: string }
        Insert: { message_id: string; user_id: string; option: number; created_at?: string }
        Update: { message_id?: string; user_id?: string; option?: number; created_at?: string }
        Relationships: []
      }
      chat_pins: {
        Row: { message_id: string; user_a: string; user_b: string; pinned_by: string | null; pinned_at: string }
        Insert: { message_id: string; user_a: string; user_b: string; pinned_by?: string | null; pinned_at?: string }
        Update: { message_id?: string; user_a?: string; user_b?: string; pinned_by?: string | null; pinned_at?: string }
        Relationships: []
      }
      hidden_messages: {
        Row: { user_id: string; message_id: string; created_at: string }
        Insert: { user_id: string; message_id: string; created_at?: string }
        Update: { user_id?: string; message_id?: string; created_at?: string }
        Relationships: []
      }
      group_message_votes: {
        Row: { message_id: string; user_id: string; option: number; created_at: string }
        Insert: { message_id: string; user_id: string; option: number; created_at?: string }
        Update: { message_id?: string; user_id?: string; option?: number; created_at?: string }
        Relationships: []
      }
      group_pins: {
        Row: { message_id: string; group_id: string; pinned_by: string | null; pinned_at: string }
        Insert: { message_id: string; group_id: string; pinned_by?: string | null; pinned_at?: string }
        Update: { message_id?: string; group_id?: string; pinned_by?: string | null; pinned_at?: string }
        Relationships: []
      }
      hidden_group_messages: {
        Row: { user_id: string; message_id: string; created_at: string }
        Insert: { user_id: string; message_id: string; created_at?: string }
        Update: { user_id?: string; message_id?: string; created_at?: string }
        Relationships: []
      }
      message_reactions: {
        Row: {
          created_at: string
          id: string
          message_id: string
          reaction_type: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          message_id: string
          reaction_type: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          message_id?: string
          reaction_type?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "message_reactions_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_reactions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      messages: {
        Row: {
          read_at: string | null
          file: Json | null
          poll: Json | null
          event: Json | null
          quote: Json | null
          view_once: boolean
          view_once_opened_at: string | null
          content: string
          created_at: string | null
          deleted_at: string | null
          delivered_at: string | null
          edited: boolean
          expires_at: string | null
          forwarded: boolean
          id: string
          image_url: string | null
          read: boolean | null
          receiver_id: string
          reply_to: string | null
          sender_id: string
        }
        Insert: {
          read_at?: string | null
          file?: Json | null
          poll?: Json | null
          event?: Json | null
          quote?: Json | null
          view_once?: boolean
          view_once_opened_at?: string | null
          content: string
          created_at?: string | null
          deleted_at?: string | null
          delivered_at?: string | null
          edited?: boolean
          expires_at?: string | null
          forwarded?: boolean
          id?: string
          image_url?: string | null
          read?: boolean | null
          receiver_id: string
          reply_to?: string | null
          sender_id: string
        }
        Update: {
          read_at?: string | null
          file?: Json | null
          poll?: Json | null
          event?: Json | null
          quote?: Json | null
          view_once?: boolean
          view_once_opened_at?: string | null
          content?: string
          created_at?: string | null
          deleted_at?: string | null
          delivered_at?: string | null
          edited?: boolean
          expires_at?: string | null
          forwarded?: boolean
          id?: string
          image_url?: string | null
          read?: boolean | null
          receiver_id?: string
          reply_to?: string | null
          sender_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "messages_receiver_id_fkey"
            columns: ["receiver_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_reply_to_fkey"
            columns: ["reply_to"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_sender_id_fkey"
            columns: ["sender_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      close_friends: {
        Row: { created_at: string; friend_id: string; user_id: string }
        Insert: { created_at?: string; friend_id: string; user_id: string }
        Update: { created_at?: string; friend_id?: string; user_id?: string }
        Relationships: []
      }
      comment_likes: {
        Row: {
          comment_id: string
          created_at: string
          user_id: string
        }
        Insert: {
          comment_id: string
          created_at?: string
          user_id: string
        }
        Update: {
          comment_id?: string
          created_at?: string
          user_id?: string
        }
        Relationships: []
      }
      post_tags: {
        Row: {
          created_at: string
          post_id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          post_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          post_id?: string
          user_id?: string
        }
        Relationships: []
      }
      story_highlights: {
        Row: {
          created_at: string
          id: string
          story_ids: string[]
          title: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          story_ids?: string[]
          title: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          story_ids?: string[]
          title?: string
          user_id?: string
        }
        Relationships: []
      }
      notification_mutes: {
        Row: {
          created_at: string
          related_id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          related_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          related_id?: string
          user_id?: string
        }
        Relationships: []
      }
      notification_preferences: {
        Row: {
          comments: boolean
          created_at: string | null
          friend_accepted: boolean
          friend_requests: boolean
          id: string
          likes: boolean
          messages: boolean
          push_enabled: boolean
          shares: boolean
          updated_at: string | null
          user_id: string
        }
        Insert: {
          comments?: boolean
          created_at?: string | null
          friend_accepted?: boolean
          friend_requests?: boolean
          id?: string
          likes?: boolean
          messages?: boolean
          push_enabled?: boolean
          shares?: boolean
          updated_at?: string | null
          user_id: string
        }
        Update: {
          comments?: boolean
          created_at?: string | null
          friend_accepted?: boolean
          friend_requests?: boolean
          id?: string
          likes?: boolean
          messages?: boolean
          push_enabled?: boolean
          shares?: boolean
          updated_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      notifications: {
        Row: {
          actor_id: string | null
          content: string
          created_at: string | null
          id: string
          read: boolean | null
          related_id: string | null
          type: string
          user_id: string
        }
        Insert: {
          actor_id?: string | null
          content: string
          created_at?: string | null
          id?: string
          read?: boolean | null
          related_id?: string | null
          type: string
          user_id: string
        }
        Update: {
          actor_id?: string | null
          content?: string
          created_at?: string | null
          id?: string
          read?: boolean | null
          related_id?: string | null
          type?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      page_followers: {
        Row: {
          created_at: string
          id: string
          page_id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          page_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          page_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "page_followers_page_id_fkey"
            columns: ["page_id"]
            isOneToOne: false
            referencedRelation: "pages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "page_followers_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      page_post_comments: {
        Row: {
          content: string
          created_at: string
          id: string
          post_id: string
          user_id: string
        }
        Insert: {
          content: string
          created_at?: string
          id?: string
          post_id: string
          user_id: string
        }
        Update: {
          content?: string
          created_at?: string
          id?: string
          post_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "page_post_comments_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "page_posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "page_post_comments_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      page_post_likes: {
        Row: {
          created_at: string
          id: string
          post_id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          post_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          post_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "page_post_likes_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "page_posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "page_post_likes_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      page_posts: {
        Row: {
          content: string
          created_at: string
          id: string
          image_url: string | null
          page_id: string
          user_id: string
        }
        Insert: {
          content: string
          created_at?: string
          id?: string
          image_url?: string | null
          page_id: string
          user_id: string
        }
        Update: {
          content?: string
          created_at?: string
          id?: string
          image_url?: string | null
          page_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "page_posts_page_id_fkey"
            columns: ["page_id"]
            isOneToOne: false
            referencedRelation: "pages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "page_posts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      pages: {
        Row: {
          about: string | null
          avatar_url: string | null
          category: string
          cover_url: string | null
          created_at: string
          description: string | null
          email: string | null
          followers_count: number
          id: string
          location: string | null
          name: string
          owner_id: string
          phone: string | null
          updated_at: string
          website: string | null
        }
        Insert: {
          about?: string | null
          avatar_url?: string | null
          category?: string
          cover_url?: string | null
          created_at?: string
          description?: string | null
          email?: string | null
          followers_count?: number
          id?: string
          location?: string | null
          name: string
          owner_id: string
          phone?: string | null
          updated_at?: string
          website?: string | null
        }
        Update: {
          about?: string | null
          avatar_url?: string | null
          category?: string
          cover_url?: string | null
          created_at?: string
          description?: string | null
          email?: string | null
          followers_count?: number
          id?: string
          location?: string | null
          name?: string
          owner_id?: string
          phone?: string | null
          updated_at?: string
          website?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "pages_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      poll_votes: {
        Row: {
          created_at: string
          id: string
          option_index: number
          poll_id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          option_index: number
          poll_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          option_index?: number
          poll_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "poll_votes_poll_id_fkey"
            columns: ["poll_id"]
            isOneToOne: false
            referencedRelation: "polls"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "poll_votes_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      polls: {
        Row: {
          created_at: string
          expires_at: string | null
          group_post_id: string | null
          id: string
          options: Json
          post_id: string | null
          question: string
          user_id: string
        }
        Insert: {
          created_at?: string
          expires_at?: string | null
          group_post_id?: string | null
          id?: string
          options?: Json
          post_id?: string | null
          question: string
          user_id: string
        }
        Update: {
          created_at?: string
          expires_at?: string | null
          group_post_id?: string | null
          id?: string
          options?: Json
          post_id?: string | null
          question?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "polls_group_post_id_fkey"
            columns: ["group_post_id"]
            isOneToOne: false
            referencedRelation: "group_posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "polls_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "polls_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      post_tips: {
        Row: {
          amount: number
          created_at: string
          id: string
          message: string | null
          post_id: string
          receiver_id: string
          tipper_id: string
        }
        Insert: {
          amount?: number
          created_at?: string
          id?: string
          message?: string | null
          post_id: string
          receiver_id: string
          tipper_id: string
        }
        Update: {
          amount?: number
          created_at?: string
          id?: string
          message?: string | null
          post_id?: string
          receiver_id?: string
          tipper_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "post_tips_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
        ]
      }
      push_subscriptions: {
        Row: {
          auth: string
          created_at: string
          endpoint: string
          id: string
          p256dh: string
          user_id: string
        }
        Insert: {
          auth: string
          created_at?: string
          endpoint: string
          id?: string
          p256dh: string
          user_id: string
        }
        Update: {
          auth?: string
          created_at?: string
          endpoint?: string
          id?: string
          p256dh?: string
          user_id?: string
        }
        Relationships: []
      }
      posts: {
        Row: {
          audience: string
          background: string | null
          location: string | null
          content: string
          created_at: string | null
          edited_at: string | null
          expires_at: string | null
          id: string
          image_url: string | null
          image_previews: string[]
          image_urls: string[] | null
          user_id: string
          video_url: string | null
        }
        Insert: {
          audience?: string
          background?: string | null
          location?: string | null
          content: string
          created_at?: string | null
          edited_at?: string | null
          expires_at?: string | null
          id?: string
          image_url?: string | null
          image_previews?: string[]
          image_urls?: string[] | null
          user_id: string
          video_url?: string | null
        }
        Update: {
          audience?: string
          background?: string | null
          location?: string | null
          content?: string
          created_at?: string | null
          edited_at?: string | null
          expires_at?: string | null
          id?: string
          image_url?: string | null
          image_previews?: string[]
          image_urls?: string[] | null
          user_id?: string
          video_url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "posts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          allow_reshare: boolean
          hide_last_seen: boolean
          read_receipts: boolean
          hometown: string | null
          birthday: string | null
          birthday_visibility: string
          relationship_status: string | null
          avatar_url: string | null
          banned_at: string | null
          bio: string | null
          cover_url: string | null
          created_at: string | null
          education: string | null
          full_name: string | null
          id: string
          is_verified: boolean
          location: string | null
          website: string | null
          work: string | null
        }
        Insert: {
          allow_reshare?: boolean
          hide_last_seen?: boolean
          read_receipts?: boolean
          hometown?: string | null
          birthday?: string | null
          birthday_visibility?: string
          relationship_status?: string | null
          avatar_url?: string | null
          banned_at?: string | null
          bio?: string | null
          cover_url?: string | null
          created_at?: string | null
          education?: string | null
          full_name?: string | null
          id: string
          is_verified?: boolean
          location?: string | null
          website?: string | null
          work?: string | null
        }
        Update: {
          allow_reshare?: boolean
          hide_last_seen?: boolean
          read_receipts?: boolean
          hometown?: string | null
          birthday?: string | null
          birthday_visibility?: string
          relationship_status?: string | null
          avatar_url?: string | null
          banned_at?: string | null
          bio?: string | null
          cover_url?: string | null
          created_at?: string | null
          education?: string | null
          full_name?: string | null
          id?: string
          is_verified?: boolean
          location?: string | null
          website?: string | null
          work?: string | null
        }
        Relationships: []
      }
      reactions: {
        Row: {
          created_at: string | null
          id: string
          post_id: string
          reaction_type: string
          user_id: string
        }
        Insert: {
          created_at?: string | null
          id?: string
          post_id: string
          reaction_type: string
          user_id: string
        }
        Update: {
          created_at?: string | null
          id?: string
          post_id?: string
          reaction_type?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "reactions_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reactions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      reel_comments: {
        Row: {
          content: string
          created_at: string | null
          edited_at: string | null
          id: string
          parent_id: string | null
          reel_id: string
          user_id: string
        }
        Insert: {
          content: string
          created_at?: string | null
          edited_at?: string | null
          id?: string
          parent_id?: string | null
          reel_id: string
          user_id: string
        }
        Update: {
          content?: string
          created_at?: string | null
          edited_at?: string | null
          id?: string
          parent_id?: string | null
          reel_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "reel_comments_reel_id_fkey"
            columns: ["reel_id"]
            isOneToOne: false
            referencedRelation: "reels"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reel_comments_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      reel_likes: {
        Row: {
          created_at: string | null
          id: string
          reel_id: string
          user_id: string
        }
        Insert: {
          created_at?: string | null
          id?: string
          reel_id: string
          user_id: string
        }
        Update: {
          created_at?: string | null
          id?: string
          reel_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "reel_likes_reel_id_fkey"
            columns: ["reel_id"]
            isOneToOne: false
            referencedRelation: "reels"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reel_likes_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      reels: {
        Row: {
          caption: string | null
          created_at: string
          id: string
          likes_count: number | null
          shares_count: number | null
          thumbnail_url: string | null
          user_id: string
          video_url: string
          views_count: number | null
        }
        Insert: {
          caption?: string | null
          created_at?: string
          id?: string
          likes_count?: number | null
          shares_count?: number | null
          thumbnail_url?: string | null
          user_id: string
          video_url: string
          views_count?: number | null
        }
        Update: {
          caption?: string | null
          created_at?: string
          id?: string
          likes_count?: number | null
          shares_count?: number | null
          thumbnail_url?: string | null
          user_id?: string
          video_url?: string
          views_count?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "reels_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      reports: {
        Row: {
          created_at: string
          description: string | null
          id: string
          reason: string
          reported_id: string
          reported_type: string
          reporter_id: string
          status: string
        }
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          reason: string
          reported_id: string
          reported_type: string
          reporter_id: string
          status?: string
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          reason?: string
          reported_id?: string
          reported_type?: string
          reporter_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "reports_reporter_id_fkey"
            columns: ["reporter_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      saved_collections: {
        Row: { id: string; user_id: string; name: string; created_at: string }
        Insert: { id?: string; user_id: string; name: string; created_at?: string }
        Update: { id?: string; user_id?: string; name?: string; created_at?: string }
        Relationships: []
      }
      saved_posts: {
        Row: {
          collection_id: string | null
          created_at: string
          id: string
          post_id: string
          user_id: string
        }
        Insert: {
          collection_id?: string | null
          created_at?: string
          id?: string
          post_id: string
          user_id: string
        }
        Update: {
          collection_id?: string | null
          created_at?: string
          id?: string
          post_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "saved_posts_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "saved_posts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      shared_posts: {
        Row: {
          content: string | null
          created_at: string
          group_id: string | null
          id: string
          original_post_id: string
          user_id: string
        }
        Insert: {
          content?: string | null
          created_at?: string
          group_id?: string | null
          id?: string
          original_post_id: string
          user_id: string
        }
        Update: {
          content?: string | null
          created_at?: string
          group_id?: string | null
          id?: string
          original_post_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "shared_posts_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shared_posts_original_post_id_fkey"
            columns: ["original_post_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shared_posts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      starred_messages: {
        Row: {
          chat_kind: string
          created_at: string
          message_id: string
          user_id: string
        }
        Insert: {
          chat_kind: string
          created_at?: string
          message_id: string
          user_id: string
        }
        Update: {
          chat_kind?: string
          created_at?: string
          message_id?: string
          user_id?: string
        }
        Relationships: []
      }
      stories: {
        Row: {
          overlay: Json | null
          audience: string
          caption: string | null
          created_at: string
          expires_at: string
          id: string
          media_type: string
          media_url: string
          user_id: string
        }
        Insert: {
          overlay?: Json | null
          audience?: string
          caption?: string | null
          created_at?: string
          expires_at?: string
          id?: string
          media_type?: string
          media_url: string
          user_id: string
        }
        Update: {
          overlay?: Json | null
          audience?: string
          caption?: string | null
          created_at?: string
          expires_at?: string
          id?: string
          media_type?: string
          media_url?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "stories_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      story_reactions: {
        Row: {
          created_at: string
          id: string
          reaction_type: string
          story_id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          reaction_type: string
          story_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          reaction_type?: string
          story_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "story_reactions_story_id_fkey"
            columns: ["story_id"]
            isOneToOne: false
            referencedRelation: "stories"
            referencedColumns: ["id"]
          },
        ]
      }
      story_views: {
        Row: {
          id: string
          story_id: string
          viewed_at: string
          viewer_id: string
        }
        Insert: {
          id?: string
          story_id: string
          viewed_at?: string
          viewer_id: string
        }
        Update: {
          id?: string
          story_id?: string
          viewed_at?: string
          viewer_id?: string
        }
        Relationships: []
      }
      call_logs: {
        Row: {
          id: string
          caller_id: string
          callee_id: string
          video: boolean
          status: string
          started_at: string
          answered_at: string | null
          ended_at: string | null
          duration: number | null
        }
        Insert: {
          id?: string
          caller_id: string
          callee_id: string
          video?: boolean
          status?: string
          started_at?: string
          answered_at?: string | null
          ended_at?: string | null
          duration?: number | null
        }
        Update: {
          id?: string
          caller_id?: string
          callee_id?: string
          video?: boolean
          status?: string
          started_at?: string
          answered_at?: string | null
          ended_at?: string | null
          duration?: number | null
        }
        Relationships: []
      }
      post_shares: {
        Row: { id: string; post_id: string; user_id: string; via: string; created_at: string }
        Insert: { id?: string; post_id: string; user_id: string; via?: string; created_at?: string }
        Update: { id?: string; post_id?: string; user_id?: string; via?: string; created_at?: string }
        Relationships: []
      }
      reel_shares: {
        Row: { id: string; reel_id: string; user_id: string; via: string; created_at: string }
        Insert: { id?: string; reel_id: string; user_id: string; via?: string; created_at?: string }
        Update: { id?: string; reel_id?: string; user_id?: string; via?: string; created_at?: string }
        Relationships: []
      }
      reel_comment_likes: {
        Row: { comment_id: string; user_id: string; reaction_type: string; created_at: string }
        Insert: { comment_id: string; user_id: string; reaction_type?: string; created_at?: string }
        Update: { comment_id?: string; user_id?: string; reaction_type?: string; created_at?: string }
        Relationships: []
      }
      post_snoozes: {
        Row: { user_id: string; snoozed_id: string; until: string }
        Insert: { user_id: string; snoozed_id: string; until: string }
        Update: { user_id?: string; snoozed_id?: string; until?: string }
        Relationships: []
      }
      story_mutes: {
        Row: {
          created_at: string
          muted_id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          muted_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          muted_id?: string
          user_id?: string
        }
        Relationships: []
      }
      user_achievements: {
        Row: {
          achieved_at: string
          achievement_type: string
          id: string
          user_id: string
        }
        Insert: {
          achieved_at?: string
          achievement_type: string
          id?: string
          user_id: string
        }
        Update: {
          achieved_at?: string
          achievement_type?: string
          id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_achievements_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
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
      user_status: {
        Row: {
          id: string
          is_online: boolean
          last_seen: string
          user_id: string
        }
        Insert: {
          id?: string
          is_online?: boolean
          last_seen?: string
          user_id: string
        }
        Update: {
          id?: string
          is_online?: boolean
          last_seen?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_status_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      voice_room_participants: {
        Row: {
          id: string
          is_muted: boolean
          is_speaker: boolean
          joined_at: string
          room_id: string
          user_id: string
        }
        Insert: {
          id?: string
          is_muted?: boolean
          is_speaker?: boolean
          joined_at?: string
          room_id: string
          user_id: string
        }
        Update: {
          id?: string
          is_muted?: boolean
          is_speaker?: boolean
          joined_at?: string
          room_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "voice_room_participants_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "voice_rooms"
            referencedColumns: ["id"]
          },
        ]
      }
      voice_rooms: {
        Row: {
          created_at: string
          created_by: string
          group_id: string
          id: string
          is_active: boolean
          title: string
        }
        Insert: {
          created_at?: string
          created_by: string
          group_id: string
          id?: string
          is_active?: boolean
          title?: string
        }
        Update: {
          created_at?: string
          created_by?: string
          group_id?: string
          id?: string
          is_active?: boolean
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "voice_rooms_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
        ]
      }
      watch_comments: {
        Row: {
          content: string
          created_at: string
          id: string
          user_id: string
          video_id: string
        }
        Insert: {
          content: string
          created_at?: string
          id?: string
          user_id: string
          video_id: string
        }
        Update: {
          content?: string
          created_at?: string
          id?: string
          user_id?: string
          video_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "watch_comments_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "watch_comments_video_id_fkey"
            columns: ["video_id"]
            isOneToOne: false
            referencedRelation: "watch_videos"
            referencedColumns: ["id"]
          },
        ]
      }
      watch_likes: {
        Row: {
          created_at: string
          id: string
          user_id: string
          video_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          user_id: string
          video_id: string
        }
        Update: {
          created_at?: string
          id?: string
          user_id?: string
          video_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "watch_likes_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "watch_likes_video_id_fkey"
            columns: ["video_id"]
            isOneToOne: false
            referencedRelation: "watch_videos"
            referencedColumns: ["id"]
          },
        ]
      }
      watch_saves: {
        Row: {
          created_at: string
          id: string
          user_id: string
          video_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          user_id: string
          video_id: string
        }
        Update: {
          created_at?: string
          id?: string
          user_id?: string
          video_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "watch_saves_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "watch_saves_video_id_fkey"
            columns: ["video_id"]
            isOneToOne: false
            referencedRelation: "watch_videos"
            referencedColumns: ["id"]
          },
        ]
      }
      watch_videos: {
        Row: {
          category: string
          created_at: string
          description: string | null
          duration: number | null
          id: string
          likes_count: number
          thumbnail_url: string | null
          title: string
          user_id: string
          video_url: string
          views_count: number
        }
        Insert: {
          category?: string
          created_at?: string
          description?: string | null
          duration?: number | null
          id?: string
          likes_count?: number
          thumbnail_url?: string | null
          title: string
          user_id: string
          video_url: string
          views_count?: number
        }
        Update: {
          category?: string
          created_at?: string
          description?: string | null
          duration?: number | null
          id?: string
          likes_count?: number
          thumbnail_url?: string | null
          title?: string
          user_id?: string
          video_url?: string
          views_count?: number
        }
        Relationships: [
          {
            foreignKeyName: "watch_videos_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      chat_themes: {
        Row: {
          theme: string
          updated_at: string
          updated_by: string | null
          user_a: string
          user_b: string
        }
        Insert: {
          theme: string
          updated_at?: string
          updated_by?: string | null
          user_a: string
          user_b: string
        }
        Update: {
          theme?: string
          updated_at?: string
          updated_by?: string | null
          user_a?: string
          user_b?: string
        }
        Relationships: []
      }
      story_poll_votes: {
        Row: {
          created_at: string
          option: number
          story_id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          option: number
          story_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          option?: number
          story_id?: string
          user_id?: string
        }
        Relationships: []
      }
      view_once_media: {
        Row: {
          created_at: string
          message_id: string
          url: string
        }
        Insert: {
          created_at?: string
          message_id: string
          url: string
        }
        Update: {
          created_at?: string
          message_id?: string
          url?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      my_wrapped: {
        Args: { p_from: string; p_to: string }
        Returns: Json
      }
      mark_group_read: { Args: { _group: string }; Returns: undefined }
      mark_group_posts_seen: { Args: { _group: string }; Returns: undefined }
      my_group_new_posts: { Args: Record<PropertyKey, never>; Returns: { group_id: string; new_posts: number }[] }
      is_group_moderator: { Args: { _user_id: string; _group_id: string }; Returns: boolean }
      open_view_once: {
        Args: { _message: string }
        Returns: string | null
      }
      story_poll_results: {
        Args: { _story: string }
        Returns: { option: number; votes: number }[]
      }
      mark_messages_delivered: {
        Args: never
        Returns: undefined
      }
      save_push_subscription: {
        Args: { _auth: string; _endpoint: string; _p256dh: string }
        Returns: undefined
      }
      remove_push_subscription: {
        Args: { _endpoint: string }
        Returns: undefined
      }
      edit_group_message: {
        Args: { _content: string; _id: string }
        Returns: undefined
      }
      update_group_details: {
        Args: { _description: string | null; _group: string; _image_url: string | null; _name: string }
        Returns: undefined
      }
      cleanup_expired_posts: { Args: never; Returns: undefined }
      get_ranked_posts: {
        Args: {
          _cursor_id?: string
          _cursor_score?: number
          _feed_filter?: string
          _page_size?: number
          _user_id: string
        }
        Returns: {
          comment_count: number
          content: string
          created_at: string
          engagement_score: number
          id: string
          image_url: string
          profile_avatar_url: string
          profile_full_name: string
          profile_id: string
          profile_is_verified: boolean
          reaction_count: number
          user_id: string
          video_url: string
          background: string | null
        }[]
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      accept_group_invite: {
        Args: { _group: string }
        Returns: undefined
      }
      decline_group_invite: {
        Args: { _group: string }
        Returns: undefined
      }
      add_group_member: {
        Args: { _group: string; _user: string }
        Returns: undefined
      }
      block_user: {
        Args: { _target: string }
        Returns: undefined
      }
      delete_my_account: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      is_blocked_with: {
        Args: { _other: string }
        Returns: boolean
      }
      remove_group_member: {
        Args: { _group: string; _user: string }
        Returns: undefined
      }
      delete_group_as_last_member: {
        Args: { _group: string }
        Returns: undefined
      }
      set_group_member_role: {
        Args: { _group: string; _user: string; _role: string }
        Returns: undefined
      }
      increment_watch_views: {
        Args: { _user_id: string; _video_id: string }
        Returns: undefined
      }
      is_group_member: {
        Args: { _group_id: string; _user_id: string }
        Returns: boolean
      }
      profile_friend_stats: {
        Args: { _user_id: string }
        Returns: { friend_count: number; mutual_ids: string[] }[]
      }
      friend_suggestions: {
        Args: { _limit?: number }
        Returns: { user_id: string; mutual_count: number }[]
      }
      group_member_counts: {
        Args: { _group_ids: string[] }
        Returns: { group_id: string; member_count: number }[]
      }
      admin_usage: { Args: Record<string, never>; Returns: Json }
      trending_hashtags: { Args: { _days?: number; _limit?: number }; Returns: { tag: string; posts: number }[] }
      is_close_friend_of: { Args: { _owner: string }; Returns: boolean }
      is_friend_of: { Args: { _other: string }; Returns: boolean }
      group_member_preview: {
        Args: { _group: string; _limit?: number }
        Returns: { user_id: string; full_name: string | null; avatar_url: string | null }[]
      }
      approve_group_request: {
        Args: { _request: string }
        Returns: undefined
      }
      set_group_post_pinned: {
        Args: { _post: string; _pinned: boolean }
        Returns: undefined
      }
      mute_group_member: {
        Args: { _group: string; _user: string; _until: string | null }
        Returns: undefined
      }
      is_group_admin: {
        Args: { _user_id: string; _group_id: string }
        Returns: boolean
      }
      set_group_settings: {
        Args: { _group: string; _category: string | null; _is_private: boolean }
        Returns: undefined
      }
      set_group_posting: {
        Args: { _group: string; _who: string; _approve: boolean }
        Returns: undefined
      }
      review_group_post: {
        Args: { _post: string; _approve: boolean }
        Returns: undefined
      }
      for_you_reels: {
        Args: { _limit?: number; _exclude?: string[] }
        Returns: { id: string; score: number; explore: boolean }[]
      }
      for_you_watch: {
        Args: { _limit?: number; _exclude?: string[] }
        Returns: { id: string; score: number; explore: boolean }[]
      }
      related_watch: {
        Args: { _video: string; _limit?: number }
        Returns: { id: string; score: number }[]
      }
      admin_set_ban: {
        Args: { _user: string; _banned: boolean }
        Returns: undefined
      }
      admin_set_verified: {
        Args: { _user: string; _verified: boolean }
        Returns: undefined
      }
      is_banned: {
        Args: { _user: string }
        Returns: boolean
      }
      my_block_list: { Args: never; Returns: string[] }
      mark_notifications_seen: { Args: never; Returns: undefined }
      unseen_notification_count: { Args: never; Returns: number }
      share_preview: {
        Args: { _kind: string; _id: string }
        Returns: { title: string; description: string; image: string | null }[]
      }
    }
    Enums: {
      app_role: "admin" | "moderator" | "user"
      subscription_tier: "supporter" | "superfan" | "vip"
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
      app_role: ["admin", "moderator", "user"],
      subscription_tier: ["supporter", "superfan", "vip"],
    },
  },
} as const
