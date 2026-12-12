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

export type GoogleResult = "signed-in" | "cancelled";

export async function signInWithGoogle(): Promise<GoogleResult> {
  const g = google();
  if (!g || !WEB_CLIENT_ID) throw new Error("Google sign-in isn't set up yet.");
  await g.GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
  // Always offer the account picker, so a phone with two Google accounts can choose.
  await g.GoogleSignin.signOut().catch(() => {});
  const res = await g.GoogleSignin.signIn();
  if (res.type !== "success") return "cancelled";
  const token = res.data.idToken;
  if (!token) throw new Error("Google didn't give Ember a sign-in token. Try again.");
  const { error } = await supabase.auth.signInWithIdToken({ provider: "google", token });
  if (error) throw error;
  return "signed-in";
}
