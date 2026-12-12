/** The web app, where email links (confirm, reset password) open and the legal pages live. */
export const WEB_URL = "https://ayo-chat-xi.vercel.app";

export { SUPPORT_EMAIL } from "@shared/legal";
import { Linking } from "react-native";
import { SUPPORT_EMAIL as SUPPORT } from "@shared/legal";

/** Opens an email to Ember's support, with a subject (and an ad's reference, say) filled in. */
export function emailSupport(subject = "Ember help", body = "") {
  const url = `mailto:${SUPPORT}?subject=${encodeURIComponent(subject)}${body ? `&body=${encodeURIComponent(body)}` : ""}`;
  return Linking.openURL(url).catch(() => {});
}
