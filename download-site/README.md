# Ember download site

A one-page site whose **Download for Android** button always gets the newest Ember APK.

- `public/index.html` is the whole page (about 40 KB with its picture and font).
- `/download` (`api/download.js`) redirects to the newest APK on this repo's GitHub Releases.
  Releases tagged `native-v…` (the React Native app) win; until one exists it falls back to the
  newest `android-v…` release. `/api/latest` gives the version and size shown under the button.
- Optional env vars on Vercel: `GITHUB_TOKEN` (read-only; lifts GitHub's 60 calls an hour limit,
  though a public fallback is built in), `APK_TAG_PREFIXES` (default `native-v,android-v`).
- Hosted as its own Vercel project (`ember-download`, root directory `download-site`). Pushes
  don't deploy it automatically (`git.deploymentEnabled: false`); deploy it by hand.
- The page has `noindex` until the public launch. Remove the robots meta tag and the
  `X-Robots-Tag` header in `vercel.json` when it goes public.
