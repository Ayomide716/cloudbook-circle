import AsyncStorage from "@react-native-async-storage/async-storage";
import { useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { ScrollView, StyleSheet, TextInput, View } from "react-native";
import Animated, {
  FadeIn,
  FadeInDown,
  SlideInLeft,
  SlideInRight,
  SlideOutLeft,
  SlideOutRight,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  ZoomIn,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { GROUP_CATEGORIES } from "@shared/group-categories";
import { Avatar } from "@/components/Avatar";
import { BirthdayWheels, formatBirthday, parseBirthday, VisibilityChoice, type BirthdayVisibility } from "@/components/BirthdayPicker";
import { Button } from "@/components/Button";
import { PersonRow } from "@/components/PersonRow";
import { PressableScale } from "@/components/PressableScale";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { friendlyError } from "@/lib/errors";
import { preparePhoto, uploadMedia } from "@/lib/media";
import { useFriendActions, useSuggestions } from "@/lib/people";
import { pickPhotos } from "@/lib/pick";
import { saveMyBirthday, useMyBirthday } from "@/lib/birthdays";
import { registerPush } from "@/lib/push";
import { scheduleReminders } from "@/lib/reminders";
import { useMyProfile, useUserId } from "@/lib/session";
import { supabase } from "@/lib/supabase";
import { Icon, type IconName } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { ease, fonts, space } from "@/theme/tokens";

/** Remembered once it's been seen (or skipped), so it never comes back for this account. */
export const welcomeDoneKey = (id: string) => `ember:welcome-done:${id}`;
const interestsKey = (id: string) => `ember:interests:${id}`;

/** The web's three calm screens on what Ember is for. */
const INTRO: { icon: IconName; title: string; text: string }[] = [
  {
    icon: "Users",
    title: "Your people, closer",
    text: "Ember is for the people you actually know: family, friends, church, school and the street you live on.",
  },
  { icon: "Camera", title: "Share the everyday", text: "Posts, photos, reels and stories, shared with friends at your own pace." },
  {
    icon: "MessageCircle",
    title: "Talk the way you like",
    text: "Message one friend, or keep up with a whole group, all in one calm place.",
  },
];

/**
 * A short welcome for new accounts, once, as on the web: three screens on what Ember is for,
 * then a profile photo, a few interests and friends to add. Every step can be skipped.
 */
export default function Welcome() {
  const me = useUserId()!;
  const profile = useMyProfile().data;
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const qc = useQueryClient();
  const [step, setStep] = useState(-INTRO.length);
  const [dir, setDir] = useState(1);
  const [avatar, setAvatar] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [interests, setInterests] = useState<string[]>([]);
  const suggestions = useSuggestions(me);
  const actions = useFriendActions(me);
  const [sent, setSent] = useState<Set<string>>(new Set());
  const photo = avatar ?? profile?.avatar_url ?? null;
  const first = profile?.full_name?.split(" ")[0];
  const STEPS = 5;
  const [name, setName] = useState("");
  useEffect(() => {
    if (profile?.full_name && !name) setName(profile.full_name);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.full_name]);
  const mine = useMyBirthday(me).data;
  const [bday, setBday] = useState({ y: new Date().getFullYear() - 20, m: 0, d: 1 });
  const [bdayTouched, setBdayTouched] = useState(false);
  const [who, setWho] = useState<BirthdayVisibility>("friends");
  useEffect(() => {
    const b = parseBirthday(mine?.birthday);
    if (b && !bdayTouched) setBday(b);
    if (mine) setWho(mine.visibility);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mine]);
  const [notify, setNotify] = useState<"idle" | "asking" | "on" | "off">("idle");
  const progress = useSharedValue(0);
  const intro = step < 0 ? INTRO[step + INTRO.length] : null;
  const last = step === STEPS - 1;

  useEffect(() => {
    progress.value = withTiming(step < 0 ? 0 : (step + 1) / STEPS, { duration: 420 });
  }, [step, progress]);
  const fill = useAnimatedStyle(() => ({ width: `${progress.value * 100}%` }));

  const go = (to: number) => {
    setDir(to > step ? 1 : -1);
    setStep(to);
  };
  const finish = () => {
    AsyncStorage.setItem(welcomeDoneKey(me), "1").catch(() => {});
    scheduleReminders(me).catch(() => {});
    if (router.canGoBack()) router.back();
    else router.replace("/");
  };

  /** Saves what this step asked for (if anything changed), then moves on. */
  const next = async () => {
    try {
      if (step === 0) {
        const clean = name.trim().replace(/\s+/g, " ");
        if (clean.length >= 2 && clean !== profile?.full_name) {
          const { error } = await supabase.from("profiles").update({ full_name: clean.slice(0, 60) }).eq("id", me);
          if (error) throw error;
          qc.invalidateQueries({ queryKey: ["profile", me] });
        }
      }
      if (step === 1 && (bdayTouched || (mine && who !== mine.visibility))) {
        await saveMyBirthday(me, formatBirthday(bday.y, bday.m, bday.d), who);
        qc.invalidateQueries({ queryKey: ["my-birthday", me] });
        qc.invalidateQueries({ queryKey: ["profile-page", me] });
      }
    } catch (e) {
      toast.show(friendlyError(e), "error");
      return;
    }
    if (last) finish();
    else go(step + 1);
  };

  const turnOnNotifications = async () => {
    setNotify("asking");
    const r = await registerPush();
    setNotify(r === "denied" ? "off" : "on");
    if (r !== "denied") setTimeout(finish, 700);
  };

  const addPhoto = async () => {
    const picked = await pickPhotos(1);
    if (!picked?.[0]) return;
    setUploading(true);
    try {
      const p = await preparePhoto(picked[0].uri, picked[0].width, picked[0].height, 400);
      setAvatar(p.uri);
      const url = await uploadMedia("avatars", p.uri, "image/webp");
      const { error } = await supabase.from("profiles").update({ avatar_url: url }).eq("id", me);
      if (error) throw error;
      qc.invalidateQueries({ queryKey: ["profile", me] });
    } catch (e) {
      setAvatar(null);
      toast.show(friendlyError(e), "error");
    } finally {
      setUploading(false);
    }
  };

  const toggle = (value: string) => {
    setInterests((list) => {
      const next = list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
      AsyncStorage.setItem(interestsKey(me), JSON.stringify(next)).catch(() => {});
      return next;
    });
  };

  const add = async (id: string) => {
    setSent((s) => new Set(s).add(id));
    try {
      await actions.request(id);
    } catch (e) {
      setSent((s) => {
        const n = new Set(s);
        n.delete(id);
        return n;
      });
      toast.show(friendlyError(e), "error");
    }
  };

  const enter = dir > 0 ? SlideInRight : SlideInLeft;
  const exit = dir > 0 ? SlideOutLeft : SlideOutRight;

  return (
    <View style={[styles.root, { backgroundColor: colors.background, paddingTop: insets.top + 6, paddingBottom: insets.bottom + 12 }]}>
      <View style={styles.top}>
        <PressableScale
          onPress={() => go(step - 1)}
          disabled={step === -INTRO.length}
          style={{ opacity: step === -INTRO.length ? 0 : 1 }}
          hitSlop={10}
        >
          <Text variant="body" tone="muted" style={{ fontFamily: fonts.sansMedium }}>
            Back
          </Text>
        </PressableScale>
        {intro ? (
          <View style={styles.dots}>
            {INTRO.map((_, i) => (
              <View
                key={i}
                style={[
                  styles.dot,
                  {
                    backgroundColor: i === step + INTRO.length ? colors.foreground : colors.border,
                    width: i === step + INTRO.length ? 20 : 6,
                  },
                ]}
              />
            ))}
          </View>
        ) : (
          <View style={[styles.track, { backgroundColor: colors.border }]}>
            <Animated.View style={[styles.trackFill, { backgroundColor: colors.primary }, fill]} />
          </View>
        )}
        <PressableScale onPress={finish} hitSlop={10}>
          <Text variant="body" tone="muted" style={{ fontFamily: fonts.sansMedium }}>
            Close
          </Text>
        </PressableScale>
      </View>

      <Animated.View key={step} entering={enter.duration(320).easing(ease.out)} exiting={exit.duration(200)} style={{ flex: 1 }}>
        {intro ? (
          <View style={styles.introBody}>
            <Animated.View
              entering={ZoomIn.springify().damping(14).delay(60)}
              style={[styles.introIcon, { backgroundColor: colors.primary }]}
            >
              <Icon name={intro.icon} size={48} color={colors.primaryForeground} />
            </Animated.View>
            <Text style={styles.introTitle}>{intro.title}</Text>
            <Text variant="body" tone="muted" style={styles.introText}>
              {intro.text}
            </Text>
          </View>
        ) : (
          <ScrollView contentContainerStyle={{ paddingHorizontal: space.page, paddingBottom: 20 }} keyboardShouldPersistTaps="handled">
            <Text style={[styles.kicker, { color: colors.primary }]}>
              Step {step + 1} of {STEPS}
            </Text>
            <Text style={styles.stepTitle}>
              {step === 0
                ? first
                  ? `Welcome to Ember, ${first}`
                  : "Welcome to Ember"
                : step === 1
                  ? "When's your birthday?"
                  : step === 2
                    ? "What are you into?"
                    : step === 3
                      ? "Find your friends"
                      : "Don't miss a message"}
            </Text>
            <Text variant="body" tone="muted" style={styles.stepText}>
              {step === 0
                ? "Add a photo and the name friends know you by."
                : step === 1
                  ? "Friends get a reminder to wish you a happy birthday. You choose who sees it."
                  : step === 2
                    ? "Pick a few. Groups about them come first."
                    : step === 3
                      ? "Add a few people you know: their posts fill your feed."
                      : "Ember tells you about messages, calls and birthdays. You can change this any time in Settings."}
            </Text>

            {step === 0 && (
              <View style={{ alignItems: "center", gap: 16, paddingVertical: 20 }}>
                <PressableScale scaleTo={0.96} onPress={addPhoto} accessibilityLabel="Add a profile photo">
                  <Avatar uri={photo} name={profile?.full_name} size={128} />
                  <View style={[styles.camera, { backgroundColor: colors.foreground, borderColor: colors.background }]}>
                    <Icon name="Camera" size={18} color={colors.background} />
                  </View>
                </PressableScale>
                {uploading ? (
                  <Text variant="second" tone="muted">
                    Uploading…
                  </Text>
                ) : photo ? (
                  <Animated.Text entering={FadeInDown.duration(260)} style={[styles.looking, { color: colors.primary }]}>
                    Looking good.
                  </Animated.Text>
                ) : null}
                <View style={{ alignSelf: "stretch", gap: 6, marginTop: 4 }}>
                  <Text variant="second" tone="muted" style={{ fontFamily: fonts.sansMedium }}>
                    Your name
                  </Text>
                  <TextInput
                    value={name}
                    onChangeText={setName}
                    placeholder="First and last name"
                    placeholderTextColor={colors.mutedForeground}
                    autoCapitalize="words"
                    autoComplete="name"
                    maxLength={60}
                    returnKeyType="done"
                    style={[styles.input, { color: colors.foreground, borderColor: colors.border, backgroundColor: colors.card }]}
                  />
                </View>
              </View>
            )}

            {step === 1 && (
              <Animated.View entering={FadeIn.delay(120).duration(300)} style={{ gap: 20, paddingTop: 20 }}>
                <BirthdayWheels
                  value={bday}
                  onChange={(v) => {
                    setBday(v);
                    setBdayTouched(true);
                  }}
                />
                <View style={{ gap: 8 }}>
                  <Text variant="second" tone="muted" style={{ fontFamily: fonts.sansMedium }}>
                    Who can see it
                  </Text>
                  <VisibilityChoice value={who} onChange={setWho} />
                </View>
              </Animated.View>
            )}

            {step === 2 && (
              <View style={styles.chips}>
                {GROUP_CATEGORIES.filter((c) => c.value !== "other").map((c) => {
                  const on = interests.includes(c.value);
                  return (
                    <PressableScale
                      key={c.value}
                      scaleTo={0.94}
                      accessibilityState={{ selected: on }}
                      onPress={() => toggle(c.value)}
                      style={[
                        styles.chip,
                        { borderColor: on ? colors.foreground : colors.border, backgroundColor: on ? colors.foreground : colors.card },
                      ]}
                    >
                      <Text style={{ fontFamily: fonts.sansMedium, fontSize: 14 }} color={on ? colors.background : colors.foreground}>
                        {c.label}
                      </Text>
                    </PressableScale>
                  );
                })}
              </View>
            )}

            {step === 3 && (
              <View style={{ marginTop: 12, marginHorizontal: -space.page }}>
                {(suggestions.data ?? []).length === 0 ? (
                  <Text variant="second" tone="muted" style={{ textAlign: "center", padding: 20 }}>
                    As more people join, you'll see people you may know here.
                  </Text>
                ) : (
                  suggestions.data!.slice(0, 12).map((p, i) => (
                    <Animated.View key={p.id} entering={FadeIn.delay(i * 40).duration(260)}>
                      <PersonRow
                        name={p.full_name ?? "Ember user"}
                        avatar={p.avatar_url}
                        size={48}
                        trailing={
                          sent.has(p.id) ? (
                            <Text variant="second" tone="muted">
                              Requested
                            </Text>
                          ) : (
                            <Button label="Add" icon="UserPlus" variant="soft" onPress={() => add(p.id)} />
                          )
                        }
                      />
                    </Animated.View>
                  ))
                )}
              </View>
            )}
            {step === 4 && (
              <View style={{ alignItems: "center", paddingTop: 36, gap: 18 }}>
                <Animated.View
                  entering={ZoomIn.springify().damping(12).delay(80)}
                  style={[styles.introIcon, { backgroundColor: colors.primary, marginBottom: 0 }]}
                >
                  <Icon name={notify === "on" ? "Check" : "Bell"} size={48} color={colors.primaryForeground} />
                </Animated.View>
                {notify === "on" ? (
                  <Animated.Text entering={FadeInDown.duration(260)} style={[styles.looking, { color: colors.primary }]}>
                    You're all set.
                  </Animated.Text>
                ) : notify === "off" ? (
                  <Text variant="second" tone="muted" style={{ textAlign: "center", maxWidth: 300 }}>
                    Notifications are off. You can turn them on later in your phone's settings for Ember.
                  </Text>
                ) : null}
              </View>
            )}
          </ScrollView>
        )}
      </Animated.View>

      <View style={{ paddingHorizontal: space.page, gap: 4 }}>
        {last ? (
          notify === "idle" || notify === "asking" ? (
            <Button label="Turn on notifications" full size="lg" loading={notify === "asking"} onPress={turnOnNotifications} />
          ) : (
            <Button label="Start exploring" full size="lg" onPress={finish} />
          )
        ) : (
          <Button
            label={step === -1 ? "Set up my profile" : "Continue"}
            full
            size="lg"
            onPress={() => (step < 0 ? go(step + 1) : next())}
          />
        )}
        {intro ? (
          <Button label="Skip the intro" full variant="soft" onPress={() => go(0)} />
        ) : last ? (
          notify === "idle" ? <Button label="Not now" full variant="soft" onPress={finish} /> : null
        ) : (
          <Button label="Skip for now" full variant="soft" onPress={() => go(step + 1)} />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  top: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: space.page, height: 44 },
  dots: { flexDirection: "row", gap: 6, alignItems: "center" },
  dot: { height: 6, borderRadius: 3 },
  track: { width: 120, height: 4, borderRadius: 2, overflow: "hidden" },
  trackFill: { height: 4, borderRadius: 2 },
  input: { height: 50, borderRadius: 14, borderWidth: 1, paddingHorizontal: 14, fontFamily: fonts.sans, fontSize: 16 },
  introBody: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 32 },
  introIcon: { width: 112, height: 112, borderRadius: 36, alignItems: "center", justifyContent: "center", marginBottom: 36 },
  introTitle: { fontFamily: fonts.serif, fontSize: 32, lineHeight: 38, textAlign: "center" },
  introText: { textAlign: "center", marginTop: 12, maxWidth: 300, fontSize: 16, lineHeight: 24 },
  kicker: {
    fontFamily: fonts.sansSemiBold,
    fontSize: 11,
    letterSpacing: 1.5,
    textTransform: "uppercase",
    textAlign: "center",
    marginTop: 16,
  },
  stepTitle: { fontFamily: fonts.serif, fontSize: 28, lineHeight: 34, textAlign: "center", marginTop: 8 },
  stepText: { textAlign: "center", marginTop: 8, alignSelf: "center", maxWidth: 300 },
  camera: {
    position: "absolute",
    right: 4,
    bottom: 4,
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 3,
    alignItems: "center",
    justifyContent: "center",
  },
  looking: { fontFamily: fonts.serifItalic, fontSize: 18 },
  chips: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 8, paddingTop: 20 },
  chip: { height: 40, paddingHorizontal: 16, borderRadius: 999, borderWidth: 1, justifyContent: "center" },
});
