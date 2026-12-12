/**
 * "Finish your profile", near the top of Home, as Facebook does: for people who joined before
 * Ember asked these things (or skipped them), one missing detail at a time, filled in right
 * there. Birthday and where you live come first, since they also decide which ads you see.
 * "Not now" hides it for three days; it goes away for good once nothing is missing.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { StyleSheet, TextInput, View } from "react-native";
import Animated, { FadeIn, FadeOut, LinearTransition } from "react-native-reanimated";
import { Avatar } from "@/components/Avatar";
import { BirthdayWheels, formatBirthday, VisibilityChoice, type BirthdayVisibility } from "@/components/BirthdayPicker";
import { Button } from "@/components/Button";
import { PressableScale } from "@/components/PressableScale";
import { Sheet } from "@/components/Sheet";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { saveMyBirthday } from "@/lib/birthdays";
import { friendlyError } from "@/lib/errors";
import { preparePhoto, uploadMedia } from "@/lib/media";
import { pickPhotos } from "@/lib/pick";
import { supabase } from "@/lib/supabase";
import { Icon, type IconName } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { fonts, space } from "@/theme/tokens";

type Field = "birthday" | "location" | "avatar" | "bio" | "work";
type Details = { birthday: string | null; location: string | null; avatar_url: string | null; bio: string | null; work: string | null };

const ORDER: Field[] = ["birthday", "location", "avatar", "bio", "work"];
const ASK: Record<Field, { icon: IconName; title: string; why: string; placeholder?: string; max?: number }> = {
  birthday: { icon: "Cake", title: "Add your birthday", why: "Friends get a reminder to wish you. You choose who sees it." },
  location: {
    icon: "MapPin",
    title: "Where do you live?",
    why: "It helps friends find you and shows you what's near you.",
    placeholder: "City, for example Lagos",
    max: 60,
  },
  avatar: { icon: "Camera", title: "Add a profile photo", why: "Friends find you faster when they can see your face." },
  bio: { icon: "PenLine", title: "Say a little about yourself", why: "A line or two on your profile.", placeholder: "Your bio", max: 160 },
  work: {
    icon: "Briefcase",
    title: "Where do you work or study?",
    why: "It helps people you know find you.",
    placeholder: "Work or school",
    max: 80,
  },
};
const laterKey = (me: string) => `ember:finish-profile-later:${me}`;
const LATER_MS = 3 * 86_400_000;
const empty = (v: string | null | undefined) => !v || !v.trim();

export function FinishProfileCard({ me }: { me: string }) {
  const { colors } = useTheme();
  const toast = useToast();
  const qc = useQueryClient();
  const [later, setLater] = useState(true);
  const [skipped, setSkipped] = useState<Field[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [bdayOpen, setBdayOpen] = useState(false);
  const [bday, setBday] = useState({ y: new Date().getFullYear() - 20, m: 0, d: 1 });
  const [who, setWho] = useState<BirthdayVisibility>("friends");

  useEffect(() => {
    AsyncStorage.getItem(laterKey(me))
      .then((v) => setLater(!!v && Date.now() - Number(v) < LATER_MS))
      .catch(() => setLater(false));
  }, [me]);

  const details = useQuery({
    queryKey: ["finish-profile", me],
    enabled: !later,
    staleTime: 10 * 60_000,
    queryFn: async (): Promise<Details | null> => {
      const { data, error } = await supabase
        .from("profiles")
        .select("birthday, location, avatar_url, bio, work")
        .eq("id", me)
        .maybeSingle();
      if (error) throw error;
      return data as Details | null;
    },
  });
  const d = details.data;
  const missing = d
    ? ORDER.filter((f) =>
        f === "avatar" ? empty(d.avatar_url) : f === "birthday" ? !d.birthday : empty(d[f as "location" | "bio" | "work"])
      )
    : [];
  const field = missing.find((f) => !skipped.includes(f));
  useEffect(() => setText(""), [field]);
  if (later || !d || !field) return null;

  const done = ORDER.length - missing.length;
  const ask = ASK[field];
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["finish-profile", me] });
    qc.invalidateQueries({ queryKey: ["profile", me] });
    qc.invalidateQueries({ queryKey: ["profile-page", me] });
  };
  const notNow = () => {
    setLater(true);
    AsyncStorage.setItem(laterKey(me), String(Date.now())).catch(() => {});
  };
  const run = async (save: () => Promise<void>) => {
    setBusy(true);
    try {
      await save();
      refresh();
      toast.show("Saved to your profile");
    } catch (e) {
      toast.show(friendlyError(e), "error");
    } finally {
      setBusy(false);
    }
  };
  const saveText = () => {
    const v = field === "bio" ? text.trim() : text.trim().replace(/\s+/g, " ");
    if (v.length < 2) return;
    const value = v.slice(0, ask.max ?? 80);
    run(async () => {
      const { error } = await supabase
        .from("profiles")
        .update(field === "location" ? { location: value } : field === "bio" ? { bio: value } : { work: value })
        .eq("id", me);
      if (error) throw error;
    });
  };
  const addPhoto = async () => {
    const picked = await pickPhotos(1);
    if (!picked?.[0]) return;
    run(async () => {
      const p = await preparePhoto(picked[0].uri, picked[0].width, picked[0].height, 400);
      const url = await uploadMedia("avatars", p.uri, "image/webp");
      const { error } = await supabase.from("profiles").update({ avatar_url: url }).eq("id", me);
      if (error) throw error;
    });
  };
  const saveBirthday = () =>
    run(async () => {
      await saveMyBirthday(me, formatBirthday(bday.y, bday.m, bday.d), who);
      qc.invalidateQueries({ queryKey: ["my-birthday", me] });
      setBdayOpen(false);
    });

  return (
    <Animated.View
      entering={FadeIn.duration(260)}
      exiting={FadeOut.duration(180)}
      layout={LinearTransition}
      style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}
    >
      <View style={styles.head}>
        <Text variant="second" tone="primary" style={{ fontFamily: fonts.sansSemiBold }}>
          Finish your profile · {done} of {ORDER.length}
        </Text>
        <PressableScale accessibilityLabel="Not now" hitSlop={10} onPress={notNow}>
          <Icon name="X" size={14} color={colors.mutedForeground} />
        </PressableScale>
      </View>
      <View style={[styles.track, { backgroundColor: colors.secondary }]}>
        <View style={[styles.fill, { backgroundColor: colors.primary, width: `${(done / ORDER.length) * 100}%` }]} />
      </View>
      <Animated.View key={field} entering={FadeIn.duration(220)} style={styles.row}>
        {field === "avatar" ? (
          <Avatar uri={null} name={null} size={44} />
        ) : (
          <View style={[styles.badge, { backgroundColor: colors.accent }]}>
            <Icon name={ask.icon} size={20} color={colors.primary} />
          </View>
        )}
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={styles.title}>{ask.title}</Text>
          <Text variant="second" tone="muted">
            {ask.why}
          </Text>
        </View>
      </Animated.View>
      {(field === "location" || field === "bio" || field === "work") && (
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder={ask.placeholder}
          placeholderTextColor={colors.mutedForeground}
          maxLength={ask.max}
          multiline={field === "bio"}
          autoCapitalize={field === "bio" ? "sentences" : "words"}
          returnKeyType={field === "bio" ? "default" : "done"}
          onSubmitEditing={field === "bio" ? undefined : saveText}
          style={[styles.input, { color: colors.foreground, borderColor: colors.border, backgroundColor: colors.background }]}
        />
      )}
      <View style={styles.actions}>
        <Button label="Skip" variant="outline" onPress={() => setSkipped((s) => [...s, field])} />
        <View style={{ flex: 1 }} />
        {field === "birthday" ? (
          <Button label="Add birthday" variant="clay" onPress={() => setBdayOpen(true)} />
        ) : field === "avatar" ? (
          <Button label="Add photo" icon="Camera" variant="clay" loading={busy} onPress={addPhoto} />
        ) : (
          <Button label="Save" variant="clay" loading={busy} disabled={text.trim().length < 2} onPress={saveText} />
        )}
      </View>
      <Sheet
        open={bdayOpen}
        onClose={() => setBdayOpen(false)}
        height="fit"
        header={
          <Text variant="sectionTitle" style={{ paddingHorizontal: space.page, paddingBottom: 6 }}>
            When's your birthday?
          </Text>
        }
      >
        <View style={{ paddingHorizontal: space.page, paddingBottom: space.xl, gap: 18 }}>
          <BirthdayWheels value={bday} onChange={setBday} />
          <View style={{ gap: 8 }}>
            <Text variant="second" tone="muted" style={{ fontFamily: fonts.sansMedium }}>
              Who can see it
            </Text>
            <VisibilityChoice value={who} onChange={setWho} />
          </View>
          <Button label="Save birthday" full size="lg" loading={busy} onPress={saveBirthday} />
        </View>
      </Sheet>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: space.page,
    marginTop: 10,
    padding: 14,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 12,
  },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  track: { height: 4, borderRadius: 2, overflow: "hidden", marginTop: -4 },
  fill: { height: 4, borderRadius: 2 },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  badge: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  title: { fontFamily: fonts.sansSemiBold, fontSize: 15, lineHeight: 20 },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, minHeight: 44 },
  actions: { flexDirection: "row", alignItems: "center", gap: 8 },
});
