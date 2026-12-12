/**
 * A new Ember app (a new APK, not an over-the-air update): looks at the project's GitHub releases
 * whose tag starts with "native-v" and compares the newest with this app's own version.
 * Over-the-air updates still arrive on their own; this is only for changes that need a new install.
 */
import * as Application from "expo-application";

const REPO = "Ayomide716/cloudbook-circle";

export type NewApp = { version: string; url: string; notes: string; size: number | null };

const parts = (v: string) => v.replace(/^native-v/i, "").replace(/^v/, "").split(/[.-]/).map((n) => parseInt(n, 10) || 0);

/** True when a is a newer version than b. */
export function newer(a: string, b: string) {
  const x = parts(a);
  const y = parts(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  }
  return false;
}

export const appVersion = () => Application.nativeApplicationVersion ?? "0";

type Release = {
  tag_name: string;
  draft: boolean;
  prerelease: boolean;
  html_url: string;
  body: string | null;
  assets: { name: string; browser_download_url: string; size: number }[];
};

/** The newest app version if it's newer than this one, or null. Quiet on any failure. */
export async function findNewApp(): Promise<NewApp | null> {
  try {
    const res = await fetch(`https://api.github.com/repos/${REPO}/releases?per_page=20`, {
      headers: { Accept: "application/vnd.github+json" },
    });
    if (!res.ok) return null;
    const list = (await res.json()) as Release[];
    const latest = list
      .filter((r) => !r.draft && !r.prerelease && /^native-v\d/i.test(r.tag_name))
      .sort((a, b) => (newer(a.tag_name, b.tag_name) ? -1 : 1))[0];
    if (!latest) return null;
    const version = latest.tag_name.replace(/^native-v/i, "");
    if (!newer(version, appVersion())) return null;
    const apk = latest.assets.find((a) => a.name.toLowerCase().endsWith(".apk"));
    return {
      version,
      url: apk?.browser_download_url ?? latest.html_url,
      notes: (latest.body ?? "").trim(),
      size: apk?.size ?? null,
    };
  } catch {
    return null;
  }
}
