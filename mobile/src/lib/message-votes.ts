/** Votes on a poll in a chat (message_votes, as on the web), kept live. */
import { useCallback, useEffect, useState } from "react";
import { supabase } from "./supabase";

export type Vote = { user_id: string; option: number };
export type ChatPoll = { question: string; options: string[]; multiple: boolean };

export function readPoll(v: unknown): ChatPoll | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  if (typeof o.question !== "string" || !Array.isArray(o.options) || o.options.length < 2) return null;
  return { question: o.question.slice(0, 300), options: o.options.slice(0, 12).map((x) => String(x).slice(0, 100)), multiple: !!o.multiple };
}

export function useMessageVotes(messageId: string, me: string) {
  const [votes, setVotes] = useState<Vote[]>([]);
  const temp = !messageId || messageId.startsWith("temp-") || messageId.startsWith("local-");
  const load = useCallback(async () => {
    const { data } = await supabase.from("message_votes").select("user_id, option").eq("message_id", messageId);
    if (data) setVotes(data);
  }, [messageId]);
  useEffect(() => {
    if (temp) return;
    load();
    const ch = supabase
      .channel(`native-votes-${messageId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "message_votes", filter: `message_id=eq.${messageId}` }, () => load())
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [messageId, temp, load]);
  const mine = votes.filter((v) => v.user_id === me).map((v) => v.option);
  /** Picks an option or takes it back; with one choice only, your other pick goes. */
  const vote = async (option: number, single: boolean) => {
    if (temp) return;
    const had = mine.includes(option);
    setVotes((prev) => [
      ...prev.filter((v) => v.user_id !== me || (!single && v.option !== option)),
      ...(had ? [] : [{ user_id: me, option }]),
    ]);
    if (had) await supabase.from("message_votes").delete().eq("message_id", messageId).eq("user_id", me).eq("option", option);
    else {
      if (single && mine.length) await supabase.from("message_votes").delete().eq("message_id", messageId).eq("user_id", me);
      await supabase.from("message_votes").insert({ message_id: messageId, user_id: me, option });
    }
    load();
  };
  return { votes, mine, vote };
}

/** "📍 My location\nhttps://maps.google.com/?q=lat,lng", as the web sends it. */
export function locationOf(content: string): { lat: number; lng: number } | null {
  const m = content.match(/^📍[^\n]*\nhttps:\/\/maps\.google\.com\/\?q=(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)\s*$/);
  return m ? { lat: Number(m[1]), lng: Number(m[2]) } : null;
}
export const locationMessage = (lat: number, lng: number) => `📍 My location\nhttps://maps.google.com/?q=${lat.toFixed(6)},${lng.toFixed(6)}`;

/** Live location: "📍 Live location\nhttps://maps.google.com/?q=lat,lng#ember-live=<id>" (a map link on the web). */
export function liveOf(content: string): { id: string; lat: number; lng: number } | null {
  const m = content.match(/^📍 Live location[^\n]*\nhttps:\/\/maps\.google\.com\/\?q=(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)#ember-live=([0-9a-f-]{36})\s*$/);
  return m ? { lat: Number(m[1]), lng: Number(m[2]), id: m[3] } : null;
}
export const liveMessage = (id: string, lat: number, lng: number) =>
  `📍 Live location\nhttps://maps.google.com/?q=${lat.toFixed(6)},${lng.toFixed(6)}#ember-live=${id}`;

/** A phone contact: "👤 Name\n+234 800 000 0000" (shows as text on the web). */
export function contactOf(content: string): { name: string; phone: string } | null {
  const m = content.match(/^👤 ([^\n]{1,100})\n(\+?[\d ()-]{5,24})\s*$/);
  return m ? { name: m[1], phone: m[2].trim() } : null;
}
export const contactMessage = (name: string, phone: string) => `👤 ${name.slice(0, 100)}\n${phone.trim()}`;
