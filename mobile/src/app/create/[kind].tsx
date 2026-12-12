import { useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import { router, useLocalSearchParams } from "expo-router";
import { useMemo, useRef, useState } from "react";
import { ScrollView, StyleSheet, View, useWindowDimensions } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { GROUP_CATEGORIES } from "@shared/group-categories";
import { PAGE_CATEGORIES } from "@shared/page-categories";
import { Button } from "@/components/Button";
import { Chips } from "@/components/Chips";
import { Field } from "@/components/Field";
import { PressableScale } from "@/components/PressableScale";
import { Screen } from "@/components/Screen";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { friendlyError } from "@/lib/errors";
import { preparePhoto, uploadPhoto, type MediaFolder } from "@/lib/media";
import { pickPhotos } from "@/lib/pick";
import { useUserId } from "@/lib/session";
import { playSound } from "@/lib/sounds";
import { supabase } from "@/lib/supabase";
import { Icon } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { ease, fonts, radius, space } from "@/theme/tokens";

type Kind = "event" | "listing" | "page" | "group";
type Photo = { uri: string; width: number; height: number };

const LISTING_CATEGORIES = ["Electronics", "Vehicles", "Furniture", "Clothing", "Sports", "Books", "Home & Garden", "Toys", "Other"];
const CONDITIONS = ["New", "Like New", "Good", "Fair", "Poor"];
const MAX_PRICE = 1_000_000_000;
const TITLES: Record<Kind, string> = { event: "New event", listing: "Sell something", page: "New page", group: "Start a group" };

/** Days from today for the date row, and half hours for the time row. */
function nextDays(n: number) {
  const out: Date[] = [];
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  for (let i = 0; i < n; i++) out.push(new Date(d.getTime() + i * 864e5));
  return out;
}
const TIMES = Array.from({ length: 48 }, (_, i) => i * 30);
const timeLabel = (mins: number) =>
  new Date(2000, 0, 1, Math.floor(mins / 60), mins % 60).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const dayLabel = (d: Date, i: number) =>
  i === 0 ? "Today" : i === 1 ? "Tomorrow" : d.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" });
const LENGTHS = [
  { value: "0", label: "No end time" },
  { value: "60", label: "1 hour" },
  { value: "120", label: "2 hours" },
  { value: "180", label: "3 hours" },
  { value: "480", label: "All day" },
];

/** Making an event, a listing or a page: the same fields and tables as the web. */
export default function Create() {
  // A cover is the page's width at 16:9, set as a height: aspectRatio inside the wrapping
  // row drew the box short and the picked photo with no height (EMBER-MOBILE-Q and R).
  const { width: screenW } = useWindowDimensions();
  const tile = { width: Math.floor((screenW - space.page * 2 - 16) / 3), height: Math.floor((screenW - space.page * 2 - 16) / 3) };
  const cover = { width: "100%" as const, height: Math.round(((screenW - space.page * 2) * 9) / 16) };
  const { kind: raw } = useLocalSearchParams<{ kind: string }>();
  const kind: Kind = raw === "listing" || raw === "page" || raw === "group" ? raw : "event";
  const me = useUserId()!;
  const toast = useToast();
  const qc = useQueryClient();
  const { colors } = useTheme();
  const busy = useRef(false);
  const [saving, setSaving] = useState(false);

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [place, setPlace] = useState("");
  const [photos, setPhotos] = useState<Photo[]>([]);
  // Event
  const days = useMemo(() => nextDays(60), []);
  const [day, setDay] = useState(0);
  const now = new Date();
  const [time, setTime] = useState(
    Math.min(23 * 60 + 30, (Math.ceil((now.getHours() * 60 + now.getMinutes() + 30) / 30) * 30) % (24 * 60))
  );
  const [length, setLength] = useState("120");
  // Listing
  const [price, setPrice] = useState("");
  const [category, setCategory] = useState("Other");
  const [condition, setCondition] = useState("Good");
  // Page
  const [pageCategory, setPageCategory] = useState("business");
  // Group
  const [groupCategory, setGroupCategory] = useState<string>("other");
  const [privacy, setPrivacy] = useState<"public" | "private">("public");

  const start = new Date(days[day].getTime() + time * 60_000);
  const startPassed = kind === "event" && start.getTime() < Date.now() - 5 * 60_000;
  const priceValue = Number(price.replace(/,/g, ""));
  const priceBad = kind === "listing" && (!price || !Number.isFinite(priceValue) || priceValue < 0 || priceValue > MAX_PRICE);
  const canSave = !saving && name.trim().length > 0 && !startPassed && !priceBad;
  const maxPhotos = kind === "listing" ? 10 : 1;

  const addPhotos = async () => {
    const picked = await pickPhotos(maxPhotos - photos.length);
    if (picked) setPhotos((cur) => [...cur, ...picked].slice(0, maxPhotos));
  };

  const upload = async (folder: MediaFolder) => {
    const urls: string[] = [];
    let failed = 0;
    for (const p of photos) {
      try {
        const prepared = await preparePhoto(p.uri, p.width, p.height);
        urls.push(await uploadPhoto(folder, prepared));
      } catch {
        failed++;
      }
    }
    return { urls, failed };
  };

  const save = async () => {
    if (!canSave || busy.current) return;
    busy.current = true;
    setSaving(true);
    try {
      if (kind === "event") {
        const { urls, failed } = await upload("post-images");
        const mins = Number(length);
        const { error } = await supabase.from("events").insert({
          name: name.trim(),
          description: description.trim() || null,
          location: place.trim() || null,
          start_date: start.toISOString(),
          end_date: mins ? new Date(start.getTime() + mins * 60_000).toISOString() : null,
          cover_image: urls[0] ?? null,
          created_by: me,
        });
        if (error) throw error;
        if (failed) toast.show("The cover photo couldn't be uploaded, so the event has none.");
        qc.invalidateQueries({ queryKey: ["events"] });
        toast.show("Your event is up", "success");
        router.back();
      } else if (kind === "listing") {
        const { urls, failed } = await upload("marketplace");
        const { data, error } = await supabase
          .from("marketplace_listings")
          .insert({
            user_id: me,
            title: name.trim(),
            description: description.trim() || null,
            price: Math.round(priceValue * 100) / 100,
            category: category.toLowerCase(),
            condition: condition.toLowerCase(),
            location: place.trim() || null,
            image_urls: urls,
          })
          .select("id")
          .single();
        if (error) throw error;
        qc.invalidateQueries({ queryKey: ["listings"] });
        toast.show(failed ? `Listed. ${failed} photo${failed === 1 ? "" : "s"} couldn't be uploaded.` : "Your listing is up", "success");
        router.replace({ pathname: "/listing/[id]", params: { id: data.id } });
      } else if (kind === "group") {
        const { data, error } = await supabase
          .from("groups")
          .insert({
            name: name.trim(),
            description: description.trim() || null,
            created_by: me,
            category: groupCategory,
            is_private: privacy === "private",
          })
          .select("id")
          .single();
        if (error) throw error;
        const { urls } = await upload("post-images");
        if (urls[0]) await supabase.from("groups").update({ image_url: urls[0] }).eq("id", data.id);
        const { error: memberError } = await supabase.from("group_members").insert({ group_id: data.id, user_id: me, role: "admin" });
        if (memberError) toast.show("The group is up, but you couldn't be added to it. Open it and join.", "error");
        qc.invalidateQueries({ queryKey: ["groups"] });
        router.replace({ pathname: "/group/[id]", params: { id: data.id } });
      } else {
        const { data, error } = await supabase
          .from("pages")
          .insert({ owner_id: me, name: name.trim(), category: pageCategory, description: description.trim() || null })
          .select("id")
          .single();
        if (error) throw error;
        qc.invalidateQueries({ queryKey: ["pages"] });
        router.replace({ pathname: "/page/[id]", params: { id: data.id } });
      }
      playSound("posted");
    } catch (e) {
      toast.show(friendlyError(e), "error");
      setSaving(false);
    } finally {
      busy.current = false;
    }
  };

  return (
    <Screen title={TITLES[kind]} back padded>
      <Animated.View entering={FadeInDown.duration(320).easing(ease.out)} style={{ gap: 16, paddingBottom: 24 }}>
        {kind !== "page" && (
          <View style={styles.photos}>
            {photos.map((p, i) => (
              <View key={p.uri} style={[styles.photo, kind !== "listing" ? cover : tile]}>
                <Image source={{ uri: p.uri }} style={StyleSheet.absoluteFill} contentFit="cover" />
                <PressableScale
                  accessibilityLabel="Remove photo"
                  hitSlop={8}
                  onPress={() => setPhotos((cur) => cur.filter((_, j) => j !== i))}
                  style={styles.remove}
                >
                  <Icon name="X" size={14} color="#fff" />
                </PressableScale>
              </View>
            ))}
            {photos.length < maxPhotos && (
              <PressableScale
                accessibilityRole="button"
                scaleTo={0.97}
                onPress={addPhotos}
                style={[
                  styles.photo,
                  kind !== "listing" ? cover : tile,
                  styles.addPhoto,
                  { borderColor: colors.border, backgroundColor: colors.secondary },
                ]}
              >
                <Icon name="ImagePlus" size={24} color={colors.mutedForeground} />
                <Text variant="chip" tone="muted">
                  {kind === "event"
                    ? "Add a cover photo"
                    : kind === "group"
                      ? "Add a group photo"
                      : photos.length
                        ? "Add more"
                        : "Add photos"}
                </Text>
              </PressableScale>
            )}
          </View>
        )}

        <Field
          label={
            kind === "event" ? "Event name" : kind === "listing" ? "What are you selling?" : kind === "group" ? "Group name" : "Page name"
          }
          value={name}
          onChangeText={setName}
          maxLength={120}
        />

        {kind === "listing" && <Field label="Price (₦)" value={price} onChangeText={setPrice} keyboardType="decimal-pad" placeholder="0" />}

        {kind === "event" && (
          <View style={{ gap: 8 }}>
            <Text variant="second" style={styles.label}>
              When
            </Text>
            <ChoiceRow
              items={days.map((d, i) => ({ key: String(i), label: dayLabel(d, i) }))}
              value={String(day)}
              onChange={(v) => setDay(Number(v))}
            />
            <ChoiceRow
              items={TIMES.map((t) => ({ key: String(t), label: timeLabel(t) }))}
              value={String(time)}
              onChange={(v) => setTime(Number(v))}
            />
            {startPassed && (
              <Text variant="second" tone="primary">
                That time has already passed today.
              </Text>
            )}
            <Text variant="second" style={[styles.label, { marginTop: 6 }]}>
              How long
            </Text>
            <View style={styles.bleed}>
              <Chips options={LENGTHS} value={length} onChange={setLength} />
            </View>
          </View>
        )}

        {kind === "listing" && (
          <View style={{ gap: 8 }}>
            <Text variant="second" style={styles.label}>
              Category
            </Text>
            <View style={styles.bleed}>
              <Chips options={LISTING_CATEGORIES.map((c) => ({ value: c, label: c }))} value={category} onChange={setCategory} />
            </View>
            <Text variant="second" style={[styles.label, { marginTop: 6 }]}>
              Condition
            </Text>
            <View style={styles.bleed}>
              <Chips options={CONDITIONS.map((c) => ({ value: c, label: c }))} value={condition} onChange={setCondition} />
            </View>
          </View>
        )}

        {kind === "group" && (
          <View style={{ gap: 8 }}>
            <Text variant="second" style={styles.label}>
              What it's about
            </Text>
            <View style={styles.bleed}>
              {" "}
              <Chips
                options={GROUP_CATEGORIES.map((c) => ({ value: c.value as string, label: c.label }))}
                value={groupCategory}
                onChange={setGroupCategory}
              />
            </View>
            <Text variant="second" style={[styles.label, { marginTop: 6 }]}>
              Who can join
            </Text>
            <View style={styles.bleed}>
              <Chips
                scroll={false}
                options={[
                  { value: "public" as const, label: "Anyone" },
                  { value: "private" as const, label: "People you approve" },
                ]}
                value={privacy}
                onChange={setPrivacy}
              />
            </View>
            <Text variant="second" tone="muted">
              {privacy === "public"
                ? "Anyone can find it, join and see its posts."
                : "Anyone can find it, but only members see its posts. You approve each request."}
            </Text>
          </View>
        )}

        {kind === "page" && (
          <View style={{ gap: 8 }}>
            <Text variant="second" style={styles.label}>
              Category
            </Text>
            <View style={styles.bleed}>
              <Chips options={PAGE_CATEGORIES} value={pageCategory} onChange={setPageCategory} />
            </View>
          </View>
        )}

        {(kind === "event" || kind === "listing") && (
          <Field label="Where" icon="MapPin" value={place} onChangeText={setPlace} maxLength={120} />
        )}

        <Field
          label={kind === "page" || kind === "group" ? "What's it about?" : "Details"}
          value={description}
          onChangeText={setDescription}
          multiline
          maxLength={2000}
        />

        <Button
          label={
            saving
              ? "Saving…"
              : kind === "event"
                ? "Create event"
                : kind === "listing"
                  ? "Publish listing"
                  : kind === "group"
                    ? "Start group"
                    : "Create page"
          }
          full
          loading={saving}
          disabled={!canSave}
          onPress={save}
        />
      </Animated.View>
    </Screen>
  );
}

/** A sideways row of choices (days, times), the picked one in ink. */
function ChoiceRow({ items, value, onChange }: { items: { key: string; label: string }[]; value: string; onChange: (v: string) => void }) {
  const { colors } = useTheme();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
      {items.map((it) => {
        const on = it.key === value;
        return (
          <PressableScale
            key={it.key}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            scaleTo={0.95}
            onPress={() => {
              onChange(it.key);
            }}
            style={[styles.choice, { backgroundColor: on ? colors.foreground : colors.secondary }]}
          >
            <Text variant="chip" color={on ? colors.background : colors.foreground}>
              {it.label}
            </Text>
          </PressableScale>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  // Chips scroll to the screen edges, with the first one lined up with the fields.
  bleed: { marginHorizontal: -space.page },
  label: { fontFamily: fonts.sansSemiBold, marginLeft: 2 },
  photos: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  photo: { borderRadius: 14, overflow: "hidden" },
  addPhoto: { alignItems: "center", justifyContent: "center", gap: 6, borderWidth: 1, borderStyle: "dashed" },
  remove: {
    position: "absolute",
    top: 6,
    right: 6,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: "rgba(0,0,0,0.55)",
    alignItems: "center",
    justifyContent: "center",
  },
  choice: { height: 36, paddingHorizontal: 14, borderRadius: radius.round, alignItems: "center", justifyContent: "center" },
});
