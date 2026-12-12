/**
 * Android's Back button (and the back swipe): one screen back at a time, as you'd expect. On a
 * tab other than Home it goes to Home; on Home, the first press says "Press back again to leave
 * Ember" and a second within two seconds leaves. Screens with their own Back (a call, a video,
 * a chat with something open) still handle it first.
 */
import { router } from "expo-router";
import { BackHandler } from "react-native";

const TABS = ["/reels", "/chats", "/menu"];
let lastPress = 0;
let wired = false;

export function startBackButton(getPath: () => string, hint: (text: string) => void) {
  if (wired) return;
  wired = true;
  BackHandler.addEventListener("hardwareBackPress", () => {
    const path = getPath();
    if (router.canGoBack() && path !== "/" && !TABS.includes(path)) {
      router.back();
      return true;
    }
    if (TABS.includes(path)) {
      router.navigate("/");
      return true;
    }
    if (Date.now() - lastPress < 2000) return false;
    lastPress = Date.now();
    hint("Press back again to leave Ember");
    return true;
  });
}
