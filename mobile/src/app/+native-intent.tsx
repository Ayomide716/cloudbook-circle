/**
 * Ember links from outside the app (a post someone shared, the email confirmation) arrive as the
 * website's addresses. This turns each into the app's own screen, so the link opens right here
 * instead of in the browser. Anything else lands on Home.
 */
import { WEB_URL } from "@/lib/links";

const HOST = new URL(WEB_URL).host;

export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  try {
    const url = new URL(path, WEB_URL);
    // The app's own scheme (ember://…) and expo-router's own paths pass straight through.
    if (url.protocol !== "https:" && url.protocol !== "http:") return path;
    if (url.host !== HOST) return path;
    const seg = url.pathname.split("/").filter(Boolean);
    const q = url.searchParams;
    switch (seg[0]) {
      case "auth":
        if (seg[1] === "confirm") {
          // Tokens can come in the query (?token_hash=) or, from older emails, after the #.
          const hash = new URLSearchParams(url.hash.replace(/^#/, ""));
          const p = new URLSearchParams();
          for (const k of ["token_hash", "type", "code", "error_description"]) {
            const v = q.get(k) ?? hash.get(k);
            if (v) p.set(k, v);
          }
          for (const k of ["access_token", "refresh_token"]) {
            const v = hash.get(k) ?? q.get(k);
            if (v) p.set(k, v);
          }
          return `/auth-confirm?${p.toString()}`;
        }
        return "/";
      case "reset-password": {
        // The reset link: tokens after the # (older emails) or a token_hash in the query.
        const hash = new URLSearchParams(url.hash.replace(/^#/, ""));
        const p = new URLSearchParams({ type: "recovery" });
        for (const k of ["token_hash", "code", "access_token", "refresh_token", "error_description"]) {
          const v = q.get(k) ?? hash.get(k);
          if (v) p.set(k, v);
        }
        return `/auth-confirm?${p.toString()}`;
      }
      case "post":
        return seg[1] ? `/post/${encodeURIComponent(seg[1])}` : "/";
      case "profile":
        return seg[1] ? `/profile/${encodeURIComponent(seg[1])}` : "/";
      case "reels":
        return seg[1] ? `/reels?reel=${encodeURIComponent(seg[1])}` : "/reels";
      case "watch":
        return q.get("v") ? `/watch/${encodeURIComponent(q.get("v")!)}` : "/watch";
      case "groups":
        return seg[1] ? `/group/${encodeURIComponent(seg[1])}` : "/groups";
      case "explore":
        return "/explore";
      default:
        return "/";
    }
  } catch {
    return "/";
  }
}
