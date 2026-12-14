# Ember for Android and iPhone (React Native + Expo)

The native Ember app, built from the Ember blueprint. It uses the same Supabase project as the
web app and keeps the web app's look: warm paper, ink and one clay accent, Figtree and
Newsreader, Solar icons, springs and light haptics.

## Run it

```sh
cd mobile
npm install
npx expo start          # then press "a" for an Android emulator or scan the QR code
npx expo run:android    # a development build on a connected phone or emulator
npm run typecheck
```

`.env` holds the web app's public Supabase URL and anon key (the same values as `../.env`).

## Where things are

- `src/app/`: screens (Expo Router). `(tabs)/` holds Home, Reels, Chats and Menu under the
  floating glass tab bar; everything else is pushed on top.
- `src/theme/tokens.ts`: every colour, size, font and spring. Screens never hard-code one.
- `src/components/`: the shared parts (page header, back button, chips, person row, empty
  state, skeletons, toasts, switch, the tab bar and the launch animation).
- `src/lib/`: haptics, sounds, system bars (edge to edge), Supabase.
- `src/icons/solar-data.ts`: generated from the web app's icons by `npm run gen:icons`.

## Builds

The **Native app** GitHub workflow builds an installable APK for every pull request that
touches `mobile/`, with no Expo account, and photographs each screen on an Android emulator.
Both are downloads on the workflow run. Its package is `app.ember.social.next`, so it installs
beside the current Ember app while the native app is being built.
