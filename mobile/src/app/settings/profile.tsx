import { useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { Avatar } from "@/components/Avatar";
import { Button } from "@/components/Button";
import { Field } from "@/components/Field";
import { PressableScale } from "@/components/PressableScale";
import { Screen } from "@/components/Screen";
import { Sheet } from "@/components/Sheet";
import { BirthdayWheels, formatBirthday, parseBirthday, VISIBILITY, VisibilityChoice, type BirthdayVisibility } from "@/components/BirthdayPicker";
import { saveMyBirthday, useMyBirthday } from "@/lib/birthdays";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { friendlyError } from "@/lib/errors";
import { preparePhoto, uploadMedia } from "@/lib/media";
import { useProfile } from "@/lib/people";
import { pickPhotos } from "@/lib/pick";
import { useUserId } from "@/lib/session";
import { supabase } from "@/lib/supabase";
import { Icon } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { radius } from "@/theme/tokens";

const FIELDS = [
  { key: "full_name", label: "Name", max: 60 },
  { key: "bio", label: "Bio", max: 160, multiline: true },
  { key: "work", label: "Work", max: 80 },
  { key: "education", label: "Education", max: 80 },
  { key: "location", label: "Lives in", max: 60 },
  { key: "hometown", label: "From", max: 60 },
  { key: "website", label: "Website", max: 100 },
] as const;
type Key = (typeof FIELDS)[number]["key"];

/** Edit your photo, cover and details. Saves when you tap Save. */
export default function EditProfile() {
  const { colors } = useTheme();
  const me = useUserId()!;
  const toast = useToast();
  const qc = useQueryClient();
  const profile = useProfile(me).data;
  const [form, setForm] = useState<Record<Key, string>>({
    full_name: "",
    bio: "",
    work: "",
    education: "",
    location: "",
    hometown: "",
    website: "",
  });
  const [uploading, setUploading] = useState<"avatar" | "cover" | null>(null);
  const [saving, setSaving] = useState(false);
  const mine = useMyBirthday(me).data;
  const [bdayOpen, setBdayOpen] = useState(false);
  const [bdaySaving, setBdaySaving] = useState(false);
  const [bday, setBday] = useState({ y: new Date().getFullYear() - 20, m: 0, d: 1 });
  const [who, setWho] = useState<BirthdayVisibility>("friends");
  useEffect(() => {
    const b = parseBirthday(mine?.birthday);
    if (b) setBday(b);
    if (mine) setWho(mine.visibility);
  }, [mine]);

  useEffect(() => {
    if (!profile) return;
    setForm({
      full_name: profile.full_name ?? "",
      bio: profile.bio ?? "",
      work: profile.work ?? "",
      education: profile.education ?? "",
      location: profile.location ?? "",
      hometown: profile.hometown ?? "",
      website: profile.website ?? "",
    });
  }, [profile]);

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["profile", me] });
    qc.invalidateQueries({ queryKey: ["profile-page", me] });
  };

  const changePhoto = async (which: "avatar" | "cover") => {
    const picked = await pickPhotos(1);
    if (!picked?.[0]) return;
    setUploading(which);
    try {
      const p = await preparePhoto(picked[0].uri, picked[0].width, picked[0].height, which === "avatar" ? 400 : 1600);
      const url = await uploadMedia(which === "avatar" ? "avatars" : "post-images", p.uri, "image/webp");
      const { error } = await supabase
        .from("profiles")
        .update(which === "avatar" ? { avatar_url: url } : { cover_url: url })
        .eq("id", me);
      if (error) throw error;
      refresh();
    } catch (e) {
      toast.show(friendlyError(e), "error");
    } finally {
      setUploading(null);
    }
  };

  const save = async () => {
    if (!form.full_name.trim()) return toast.show("Your name can't be empty", "error");
    setSaving(true);
    const v = (k: Key) => form[k].trim() || null;
    const patch = {
      full_name: v("full_name"),
      bio: v("bio"),
      work: v("work"),
      education: v("education"),
      location: v("location"),
      hometown: v("hometown"),
      website: v("website"),
    };
    const { error } = await supabase.from("profiles").update(patch).eq("id", me);
    setSaving(false);
    if (error) return toast.show(friendlyError(error), "error");
    refresh();
    toast.show("Profile saved");
    router.back();
  };

  return (
    <Screen title="Edit profile" back padded>
      <PressableScale
        scaleTo={0.99}
        onPress={() => changePhoto("cover")}
        style={[styles.cover, { backgroundColor: colors.secondary }]}
        accessibilityLabel="Change cover photo"
      >
        {profile?.cover_url ? <Image source={{ uri: profile.cover_url }} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}
        <View style={styles.coverTag}>
          {uploading === "cover" ? <ActivityIndicator color="#fff" /> : <Icon name="Camera" size={16} color="#fff" />}
          <Text variant="chip" color="#fff">
            Cover
          </Text>
        </View>
      </PressableScale>
      <PressableScale
        scaleTo={0.96}
        onPress={() => changePhoto("avatar")}
        style={[styles.photo, { borderColor: colors.background }]}
        accessibilityLabel="Change profile photo"
      >
        <Avatar uri={profile?.avatar_url} name={profile?.full_name} size={96} />
        <View style={[styles.camera, { backgroundColor: colors.foreground, borderColor: colors.background }]}>
          {uploading === "avatar" ? (
            <ActivityIndicator size="small" color={colors.background} />
          ) : (
            <Icon name="Camera" size={14} color={colors.background} />
          )}
        </View>
      </PressableScale>
      <View style={{ gap: 14, marginTop: 8 }}>
        {FIELDS.map((f) => (
          <Field
            key={f.key}
            label={f.label}
            value={form[f.key]}
            onChangeText={(v: string) => setForm((s) => ({ ...s, [f.key]: v.slice(0, f.max) }))}
            multiline={"multiline" in f}
            autoCapitalize={f.key === "website" ? "none" : "sentences"}
          />
        ))}
        <PressableScale onPress={() => setBdayOpen(true)} style={[styles.bdayRow, { borderColor: colors.border, backgroundColor: colors.card }]}>
          <Icon name="Cake" size={20} color={colors.foreground} />
          <View style={{ flex: 1 }}>
            <Text variant="body">Birthday</Text>
            <Text variant="second" tone="muted">
              {mine?.birthday
                ? `${new Date(`${mine.birthday}T12:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" })} · ${VISIBILITY.find((v) => v.value === mine.visibility)?.label ?? "Friends"}`
                : "Add your birthday"}
            </Text>
          </View>
          <Icon name="ChevronRight" size={18} color={colors.mutedForeground} />
        </PressableScale>
        <Button label="Save" full loading={saving} onPress={save} />
      </View>
      <Sheet open={bdayOpen} onClose={() => setBdayOpen(false)} height="fit">
        <View style={{ paddingHorizontal: 20, gap: 16, paddingBottom: 12 }}>
          <Text variant="sectionTitle">Your birthday</Text>
          <BirthdayWheels value={bday} onChange={setBday} />
          <VisibilityChoice value={who} onChange={setWho} />
          <Button
            label="Save birthday"
            full
            loading={bdaySaving}
            onPress={async () => {
              setBdaySaving(true);
              try {
                await saveMyBirthday(me, formatBirthday(bday.y, bday.m, bday.d), who);
                qc.invalidateQueries({ queryKey: ["my-birthday", me] });
                setBdayOpen(false);
                toast.show("Birthday saved");
              } catch (e) {
                toast.show(friendlyError(e), "error");
              } finally {
                setBdaySaving(false);
              }
            }}
          />
          {!!mine?.birthday && (
            <Button
              label="Remove birthday"
              variant="outline"
              full
              onPress={async () => {
                try {
                  await saveMyBirthday(me, null, who);
                  qc.invalidateQueries({ queryKey: ["my-birthday", me] });
                  setBdayOpen(false);
                } catch (e) {
                  toast.show(friendlyError(e), "error");
                }
              }}
            />
          )}
        </View>
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  bdayRow: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth },
  cover: { height: 150, borderRadius: radius.card, overflow: "hidden", justifyContent: "flex-end", alignItems: "flex-end", padding: 10 },
  coverTag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(0,0,0,0.45)",
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
  },
  photo: { marginTop: -48, marginLeft: 14, alignSelf: "flex-start", borderWidth: 4, borderRadius: 999 },
  camera: {
    position: "absolute",
    right: 0,
    bottom: 0,
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
});
