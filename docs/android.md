# Ember for Android

The Android app is Ember's own website build inside a native shell ([Capacitor](https://capacitorjs.com)).
App ID: `app.ember.social`.

## Install it on a phone

1. On the Android phone, open **github.com/ayomide716/cloudbook-circle/releases/latest**.
2. Tap the `Ember-1.x.y.apk` file.
3. When Android asks, allow your browser to install apps, then tap **Install**.

A newer APK installs over the old one, and you stay signed in. Every change merged into `main` builds a
new APK (GitHub Actions → **Android app**), but most people never need it: the app updates itself.

## Updates over the air

Every website release (Vercel) also publishes the app's files:

- `/ota/manifest.json`: which version is live, and the native level it needs
- `/ota/<version>.zip`: the whole app

When the app opens or comes back to the front, it reads the manifest. If there's a newer version, it
downloads it quietly. The switch happens the next time you leave the app, so nothing changes while you're
using it. The code is in `src/lib/native/ota.ts` and the build step in `vite.config.ts`.

Safety:

- **Rollback.** A version that can't start is rolled back to the last good one automatically.
- **Native level.** Over-the-air updates only carry the web part. If a change needs a new APK (a new
  Capacitor plugin, a new permission or a native setting), raise `NATIVE_LEVEL` in
  `src/lib/native/native-level.ts`. Phones on an older APK then keep their version until they install the
  new one, instead of getting code their app can't run.

Nothing goes to Capgo's cloud. The updater plugin is used only to download and switch, and its stats are
turned off.

## Google sign-in

Google doesn't allow sign-in inside an app's web view, so the app opens the phone's browser and comes
back through `app.ember.social://auth`. Supabase must allow that address once:

**Supabase → Authentication → URL Configuration → Redirect URLs → add `app.ember.social://auth`**

Email and password sign-in works without this.

## Working on the app

```sh
npm run android:sync   # build the website and copy it into android/
npm run android        # …and open it in Android Studio (run it on a phone or emulator from there)
```

## The release key

Every APK from GitHub (the web-shell app and the native app) is signed with one private release key.
No key is kept in the repo: the workflows rebuild it from two repo secrets.

1. On a computer with Java (Android Studio includes it), make the key. Pick a long password and keep it
   in your password manager:
   `keytool -genkeypair -v -storetype PKCS12 -keystore ember-release.keystore -alias ember -keyalg RSA -keysize 4096 -validity 10000`
2. Turn the file into text:
   - Mac: `base64 -i ember-release.keystore | pbcopy` (copies it)
   - Linux: `base64 -w0 ember-release.keystore`
   - Windows (PowerShell): `[Convert]::ToBase64String([IO.File]::ReadAllBytes("ember-release.keystore")) | Set-Clipboard`
3. In GitHub: Settings > Secrets and variables > Actions > New repository secret. Add
   `EMBER_KEYSTORE_BASE64` (that text) and `EMBER_KEYSTORE_PASSWORD` (the password).
4. Keep a backup of `ember-release.keystore` somewhere private (not the repo). GitHub never shows a
   secret again, and without the key no later APK can install over the ones people have.

Until the secrets are added, native APKs keep the old test key (so they install over earlier test APKs), pull request check builds use a debug key, and releases of the web-shell app from main stop with an error. Phones with an APK signed by an older key
have to uninstall it once, because Android only installs an update signed with the same key.

For the Play Store later, the same key works as the upload key: `./gradlew bundleRelease` in `android/`
with `EMBER_UPLOAD_KEYSTORE` (the file's path), `EMBER_UPLOAD_STORE_PASSWORD`, `EMBER_UPLOAD_KEY_ALIAS`
(`ember`) and `EMBER_UPLOAD_KEY_PASSWORD` set gives the `.aab` to upload.

## Not in the app yet

- **Push notifications.** These need a Firebase project (`google-services.json`) and native push in the
  `send-push` function. Until then, Settings shows "Coming soon to the Android app".
- **iOS.** Building it needs a Mac and an Apple developer account.
