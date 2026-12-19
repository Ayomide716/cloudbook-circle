/**
 * Continue with Google: Android's own Google account picker gives an ID token, and Supabase
 * signs you in (or makes your account) with it. Shown only once the Google client ID is set
 * (EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID), so the button never appears half set up.
 */
import { supabase } from "./supabase";

const WEB_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID ?? "";

type GoogleModule = typeof import("@react-native-google-signin/google-signin");
let mod: GoogleModule | null | undefined;
function google(): GoogleModule | null {
  if (mod !== undefined) return mod;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    mod = require("@react-native-google-signin/google-signin") as GoogleModule;
    mod.GoogleSignin.configure({ webClientId: WEB_CLIENT_ID, scopes: ["profile", "email"] });
  } catch {
    mod = null;
  }
  return mod;
}

export const googleReady = () => !!WEB_CLIENT_ID && !!google();

export type GoogleAccount = { token: string; email: string; name: string | null; photo: string | null };

/** Forgets the Google account Ember last used on this phone, so the next sign-in starts fresh. */
export async function forgetGoogleAccount() {
  const g = google();
  if (!g) return;
  await g.GoogleSignin.revokeAccess().catch(() => {});
  await g.GoogleSignin.signOut().catch(() => {});
}

/**
 * Step 1: Google's own account picker. Android skips the picker when the phone has only one
 * Google account, so the caller always shows which account came back and asks before signing in
 * (a shared phone can hold someone else's Google account). Null when you backed out.
 */
export async function pickGoogleAccount(): Promise<GoogleAccount | null> {
  const g = google();
  if (!g || !WEB_CLIENT_ID) throw new Error("Google sign-in isn't set up yet.");
  await g.GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
  // Never reuse the last account Ember was given on this phone.
  await forgetGoogleAccount();
  const res = await g.GoogleSignin.signIn();
  if (res.type !== "success") return null;
  const token = res.data.idToken;
  if (!token) throw new Error("Google didn't give Ember a sign-in token. Try again.");
  const u = res.data.user;
  return { token, email: u.email, name: u.name ?? u.givenName ?? null, photo: u.photo ?? null };
}

/** Step 2, once you've said it's your account: Supabase signs you in (or makes your account). */
export async function finishGoogle(account: GoogleAccount) {
  const { error } = await supabase.auth.signInWithIdToken({ provider: "google", token: account.token });
  if (error) throw error;
}
