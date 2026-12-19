/**
 * Switch account, as on Instagram: the accounts you've signed in to on this phone, one tap to move
 * between them. Each one is remembered by its sign-in key (a refresh token) kept only on this phone,
 * in Ember's own app storage beside the session it already keeps. Moving to another account
 * forgets what the last one loaded, moves this phone's notifications to the new account, and opens
 * Home fresh.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { router } from "expo-router";
import { useSyncExternalStore } from "react";
import { registerPush, unregisterPush } from "./push";
import { queryClient } from "./query";
import { closeMini } from "./mini-player";
import { supabase } from "./supabase";

export type SavedAccount = {
  id: string;
  email: string | null;
  name: string | null;
  avatar: string | null;
  token: string;
  savedAt: number;
};

const KEY = "ember.accounts.v1";
/** Most accounts a phone keeps, as other apps allow. */
export const MAX_ACCOUNTS = 5;

let list: SavedAccount[] = [];
let loaded = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

async function load() {
  if (loaded) return;
  loaded = true;
  try {
    const raw = await AsyncStorage.getItem(KEY);
    list = raw ? (JSON.parse(raw) as SavedAccount[]) : [];
  } catch {
    list = [];
  }
  emit();
}
load();

async function store(next: SavedAccount[]) {
  list = next;
  emit();
  await AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => {});
}

export function useSavedAccounts(): SavedAccount[] {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      load();
      return () => listeners.delete(l);
    },
    () => list
  );
}

/** Remembers whoever is signed in now, with their newest sign-in key. */
export async function rememberCurrent(): Promise<SavedAccount | null> {
  await load();
  const { data } = await supabase.auth.getSession();
  const s = data.session;
  if (!s?.refresh_token) return null;
  const { data: p } = await supabase.from("profiles").select("full_name, avatar_url").eq("id", s.user.id).maybeSingle();
  const entry: SavedAccount = {
    id: s.user.id,
    email: s.user.email ?? null,
    name: p?.full_name ?? s.user.user_metadata?.full_name ?? null,
    avatar: p?.avatar_url ?? null,
    token: s.refresh_token,
    savedAt: Date.now(),
  };
  await store([entry, ...list.filter((a) => a.id !== entry.id)].slice(0, MAX_ACCOUNTS));
  return entry;
}

/** Forgets an account on this phone (it stays signed in nowhere here). */
export async function forgetAccount(id: string) {
  await load();
  await store(list.filter((a) => a.id !== id));
}

/** Removes a saved account from this phone and ends its sign-in here, so its key opens nothing. */
export async function removeAccount(id: string) {
  await load();
  const target = list.find((a) => a.id === id);
  await forgetAccount(id);
  if (!target) return;
  const fresh = await renew(target.token);
  if (!fresh) return;
  await fetch(`${process.env.EXPO_PUBLIC_SUPABASE_URL}/auth/v1/logout?scope=local`, {
    method: "POST",
    headers: { apikey: process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, Authorization: `Bearer ${fresh.access_token}` },
  }).catch(() => {});
}

/** Before leaving the current account: keep its key, take its notifications off this phone. */
async function leaveCurrent() {
  await rememberCurrent();
  await unregisterPush().catch(() => {});
  const { data } = await supabase.auth.getSession();
  const id = data.session?.user.id;
  if (id) await supabase.from("user_status").update({ is_online: false, last_seen: new Date().toISOString() }).eq("user_id", id).then(() => {}, () => {});
}

/** After a new account is signed in: start clean, bring its notifications here, open Home. */
export async function arriveFresh() {
  // Live updates were listening as the last account; the screens open again as the new one.
  await supabase.removeAllChannels().catch(() => {});
  closeMini();
  queryClient.clear();
  await AsyncStorage.removeItem("ember.cache.v1").catch(() => {});
  await rememberCurrent();
  registerPush().catch(() => {});
  // The app's screens start over for the new account (the navigator is keyed by who's signed in);
  // this also closes the add-account screen if you signed in to the account you were already on.
  setTimeout(() => {
    try {
      router.replace("/");
    } catch {
      // Already there.
    }
  }, 60);
}

// Keep the list in step with signing in and out: a new sign-in is remembered (and its key kept
// fresh as it renews), and logging out forgets that account on this phone.
let lastId: string | null = null;
supabase.auth.getSession().then(({ data }) => {
  lastId = data.session?.user.id ?? null;
  if (data.session) rememberCurrent().catch(() => {});
});
supabase.auth.onAuthStateChange((event, session) => {
  if (event === "SIGNED_OUT") {
    if (lastId) forgetAccount(lastId).catch(() => {});
    lastId = null;
    return;
  }
  if (!session) return;
  lastId = session.user.id;
  if (event === "SIGNED_IN" || event === "TOKEN_REFRESHED") {
    // After the auth call has finished, so getSession sees the new one.
    setTimeout(() => rememberCurrent().catch(() => {}), 0);
  }
});

/** Trades a saved key for a new session without changing who's signed in. Null if it's no longer good. */
async function renew(token: string): Promise<{ access_token: string; refresh_token: string } | null> {
  try {
    const res = await fetch(`${process.env.EXPO_PUBLIC_SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY! },
      body: JSON.stringify({ refresh_token: token }),
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { access_token?: string; refresh_token?: string };
    return body.access_token && body.refresh_token ? { access_token: body.access_token, refresh_token: body.refresh_token } : null;
  } catch {
    return null;
  }
}

/** Moves to a saved account. If its key no longer works (it signed out elsewhere), asks to sign in again. */
export async function switchTo(target: SavedAccount): Promise<"switched" | "sign-in-again"> {
  const { data } = await supabase.auth.getSession();
  if (data.session?.user.id === target.id) return "switched";
  // Check the saved key first, on its own: a key that no longer works must not touch the account
  // you're on now (Supabase would sign it out).
  const fresh = await renew(target.token);
  if (!fresh) {
    await forgetAccount(target.id);
    return "sign-in-again";
  }
  await leaveCurrent();
  // Nothing the last account loaded shows, even for a moment, as the new one.
  queryClient.clear();
  const { error } = await supabase.auth.setSession(fresh);
  if (error) {
    registerPush().catch(() => {});
    await forgetAccount(target.id);
    return "sign-in-again";
  }
  await arriveFresh();
  return "switched";
}

/** Just before signing in to another account: the current one is kept to come back to. */
export async function startAdding() {
  const { data } = await supabase.auth.getSession();
  if (data.session) await leaveCurrent();
  queryClient.clear();
}

/** The sign-in didn't happen: the current account carries on as before. */
export async function cancelAdding() {
  const { data } = await supabase.auth.getSession();
  if (data.session) registerPush().catch(() => {});
}
