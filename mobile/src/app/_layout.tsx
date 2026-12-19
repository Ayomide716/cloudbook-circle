import { useFonts } from "expo-font";
import { Stack, usePathname } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { watchForUpdates } from "@/lib/updates";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import { SplashOverlay } from "@/components/SplashOverlay";
import { ConfirmProvider } from "@/components/Confirm";
import { ToastProvider, useToast } from "@/components/Toast";
import { MiniPlayer } from "@/components/video/MiniPlayer";
import { VoiceNowBar } from "@/components/chat/VoiceNowBar";
import { PortalHost } from "@/components/Portal";
import { UploadCorner } from "@/components/UploadCorner";
import { CallProvider } from "@/lib/calls/CallProvider";
import { ActiveCallHost, CallBarLayout, FloatingWindowLayer } from "@/lib/calls/ActiveCall";
import { persistOptions, queryClient } from "@/lib/query";
import { SessionProvider, useSession } from "@/lib/session";
import { initSentry, wrapRoot } from "@/lib/sentry";
import { usePresence } from "@/lib/presence";
import { useAppBadge } from "@/lib/app-badge";
import { useChatsLive } from "@/lib/chats";
import { useNotesLive } from "@/lib/notifications";
import { useCallLogsLive } from "@/lib/calls/history";
import { getPushPath, setPushPath, signOut, usePush } from "@/lib/push";
import { useShareIn } from "@/lib/share-in";
import { usePhoneExtras } from "@/lib/phone-extras";
import { useBanCheck } from "@/lib/admin";
import "@/lib/accounts";
import "@/lib/outbox";
import { WhatsNew } from "@/components/WhatsNew";
import { NewAppVersion } from "@/components/NewAppVersion";
import { ReportSheet } from "@/components/ReportSheet";
import { AppLock } from "@/components/AppLock";
import { setViewer } from "@/lib/views";
import { Alert } from "react-native";
import { preloadSounds } from "@/lib/sounds";
import { startBackgroundSweep } from "@/lib/background-sweep";
import { resumeAfterOtherApp } from "@/lib/resume";
import { startBackButton } from "@/lib/back-button";
import { ThemeProvider, useTheme } from "@/theme/ThemeProvider";

// The plain system launch screen stays up until the fonts are in; then the "ember." splash takes over.
SplashScreen.preventAutoHideAsync().catch(() => {});
initSentry();

export default wrapRoot(RootLayout);

function RootLayout() {
  const [loaded, error] = useFonts({
    "Figtree-Regular": require("../../assets/fonts/Figtree-Regular.ttf"),
    "Figtree-Medium": require("../../assets/fonts/Figtree-Medium.ttf"),
    "Figtree-SemiBold": require("../../assets/fonts/Figtree-SemiBold.ttf"),
    "Figtree-Bold": require("../../assets/fonts/Figtree-Bold.ttf"),
    "Newsreader-Medium": require("../../assets/fonts/Newsreader-Medium.ttf"),
    "Newsreader-MediumItalic": require("../../assets/fonts/Newsreader-MediumItalic.ttf"),
  });

  useEffect(() => {
    preloadSounds();
    startBackgroundSweep();
    return watchForUpdates();
  }, []);

  if (!loaded && !error) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ThemeProvider>
          <PersistQueryClientProvider client={queryClient} persistOptions={persistOptions}>
            <SessionProvider>
              <ToastProvider>
                <ConfirmProvider>
                  <CallProvider>
                    <ActiveCallHost>
                      <CallBarLayout>
                        <Shell />
                      </CallBarLayout>
                      <FloatingWindowLayer />
                      <VoiceNowBar />
                      <PortalHost />
                      <MiniPlayer />
                    </ActiveCallHost>
                  </CallProvider>
                </ConfirmProvider>
              </ToastProvider>
            </SessionProvider>
          </PersistQueryClientProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

function Shell() {
  const { colors } = useTheme();
  const { session, ready } = useSession();
  setViewer(session?.user.id ?? null);
  const signedIn = !!session;
  usePush(signedIn);
  useShareIn(signedIn);
  usePhoneExtras(session?.user.id ?? null);
  usePresence(session?.user.id ?? null);
  useChatsLive(session?.user.id ?? null);
  useNotesLive(session?.user.id ?? null);
  useCallLogsLive(session?.user.id ?? null);
  useAppBadge(session?.user.id ?? null);
  useBanCheck(session?.user.id, (info) => {
    const until = info.until
      ? new Date(info.until).toLocaleDateString(undefined, { day: "numeric", month: "long", hour: "numeric", minute: "2-digit" })
      : null;
    signOut().finally(() =>
      info.banned || !until
        ? Alert.alert("Account banned", "Ember's admins have banned this account, so you've been signed out.")
        : Alert.alert(
            "Account suspended",
            `Ember's admins have suspended this account until ${until}${info.reason ? `, because: ${info.reason}` : ""}. You've been signed out until then.`
          )
    );
  });
  const path = usePathname();
  useEffect(() => setPushPath(path), [path]);
  const toast = useToast();
  useEffect(() => startBackButton(getPushPath, (t) => toast.show(t)), [toast]);
  // Android closed Ember while a file was open in another app: back to that chat.
  useEffect(() => {
    if (signedIn && ready) resumeAfterOtherApp();
  }, [signedIn, ready]);
  return (
    <>
      {ready && (
        <Stack
          // A new account starts its screens over, so nothing of the last one stays open.
          key={session?.user.id ?? "signed-out"}
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: colors.background },
            // A quick slide: about 200 ms on Android (the old slide took 400 ms).
            animation: "ios_from_right",
            animationDuration: 220,
            gestureEnabled: true,
            fullScreenGestureEnabled: true,
            // Screens underneath stop redrawing (live updates wait until you're back), so the one
            // you're looking at gets the phone's full attention.
            freezeOnBlur: true,
          }}
        >
          <Stack.Protected guard={signedIn}>
            <Stack.Screen name="(tabs)" />
            <Stack.Screen
              name="compose"
              options={{ presentation: "modal", animation: "slide_from_bottom", gestureDirection: "vertical" }}
            />
            <Stack.Screen name="post/[id]" />
            <Stack.Screen name="chat/[id]" />
            <Stack.Screen name="group-chat/[id]" />
            <Stack.Screen name="group-chat-new" />
            <Stack.Screen name="profile/[id]" />
            <Stack.Screen name="friends" />
            <Stack.Screen name="notifications" />
            <Stack.Screen name="saved" />
            <Stack.Screen name="search" options={{ animation: "fade" }} />
            <Stack.Screen name="explore" />
            <Stack.Screen name="memories" />
            <Stack.Screen name="share" options={{ animation: "slide_from_bottom" }} />
            <Stack.Screen name="live-map" />
            <Stack.Screen name="new-password" options={{ gestureEnabled: false }} />
            <Stack.Screen name="qr" options={{ animation: "slide_from_bottom", contentStyle: { backgroundColor: "#000" } }} />
            <Stack.Screen
              name="wrapped"
              options={{ animation: "fade_from_bottom", gestureEnabled: false, contentStyle: { backgroundColor: "#141210" } }}
            />
            <Stack.Screen name="settings/index" />
            <Stack.Screen name="settings/profile" />
            <Stack.Screen name="settings/about" />
            <Stack.Screen name="pro" />
            <Stack.Screen name="verify" />
            <Stack.Screen name="groups" />
            <Stack.Screen name="group/[id]" />
            <Stack.Screen name="events" />
            <Stack.Screen name="marketplace" />
            <Stack.Screen name="listing/[id]" />
            <Stack.Screen name="pages" />
            <Stack.Screen name="page/[id]" />
            <Stack.Screen name="watch" />
            <Stack.Screen name="watch/[id]" />
            <Stack.Screen name="watch-new" />
            <Stack.Screen name="offline" />
            <Stack.Screen name="welcome" options={{ animation: "fade_from_bottom", gestureEnabled: false }} />
            <Stack.Screen name="admin" />
            <Stack.Screen name="admin-person/[id]" />
            <Stack.Screen name="add-account" options={{ animation: "slide_from_bottom" }} />
            <Stack.Screen name="friends-of/[id]" />
            <Stack.Screen name="close-friends" />
            <Stack.Screen name="ads/index" />
            <Stack.Screen name="ads/new" options={{ animation: "slide_from_bottom" }} />
            <Stack.Screen name="ads/[id]" />
            <Stack.Screen name="ads/preview" options={{ animation: "slide_from_bottom" }} />
            <Stack.Screen name="pay-return" options={{ animation: "none" }} />
            <Stack.Screen name="archive" />
            <Stack.Screen name="hashtag/[tag]" />
            <Stack.Screen name="create/[kind]" />
            <Stack.Screen name="reel-new" options={{ animation: "slide_from_bottom", contentStyle: { backgroundColor: "#000" } }} />
            <Stack.Screen name="story-new" options={{ animation: "slide_from_bottom", contentStyle: { backgroundColor: "#000" } }} />
            <Stack.Screen name="video/[id]" options={{ animation: "fade_from_bottom", contentStyle: { backgroundColor: "#000" } }} />
            <Stack.Screen
              name="story/[userId]"
              options={{ animation: "none", presentation: "transparentModal", contentStyle: { backgroundColor: "transparent" } }}
            />
            <Stack.Screen
              name="call"
              options={{ animation: "fade", gestureEnabled: false, contentStyle: { backgroundColor: "#1B1A17" } }}
            />
            <Stack.Screen
              name="group-call"
              options={{ animation: "fade", gestureEnabled: false, contentStyle: { backgroundColor: "#1B1A17" } }}
            />
          </Stack.Protected>
          <Stack.Protected guard={!signedIn}>
            <Stack.Screen name="(auth)" options={{ animation: "fade" }} />
          </Stack.Protected>
          <Stack.Screen name="auth-confirm" options={{ animation: "fade", gestureEnabled: false }} />
          <Stack.Screen name="parts" />
          <Stack.Screen name="legal/[doc]" />
        </Stack>
      )}
      {signedIn && <UploadCorner />}
      {signedIn && ready && <WhatsNew />}
      {signedIn && ready && <NewAppVersion />}
      <ReportSheet />
      <AppLock signedIn={signedIn} />
      <StatusBar style="auto" />
      <SplashOverlay />
    </>
  );
}
