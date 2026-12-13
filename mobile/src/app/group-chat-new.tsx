export { RouteError as ErrorBoundary } from "@/components/RouteError";
/**
 * "New group", as on WhatsApp: a name, a photo if you like, and the friends to add. The chat opens
 * straight away; each friend picked gets an invite and is in once they accept it.
 */
import { useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { router } from "expo-router";
import { useMemo, useState } from "react";
import { FlatList, KeyboardAvoidingView, StyleSheet, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Avatar } from "@/components/Avatar";
import { BackButton } from "@/components/BackButton";
import { Button } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { PressableScale } from "@/components/PressableScale";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { useFriends } from "@/lib/chats";
import { friendlyError } from "@/lib/errors";
import { createGroupChat, groupChatsKey } from "@/lib/group-chats";
import { preparePhoto, uploadPhoto } from "@/lib/media";
import { useUserId } from "@/lib/session";
import { useSystemBars } from "@/lib/system-bars";
import { Icon } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { fonts, space } from "@/theme/tokens";

export default function NewGroupChat() {
  const me = useUserId();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const qc = useQueryClient();
  useSystemBars();
  const friends = useFriends(me);
  const [name, setName] = useState("");
  const [photo, setPhoto] = useState<ImagePicker.ImagePickerAsset | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const shown = useMemo(() => {
    const term = query.trim().toLowerCase();
    return (friends.data ?? []).filter((f) => !term || (f.full_name ?? "").toLowerCase().includes(term));
  }, [friends.data, query]);

  const choosePhoto = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 1, allowsEditing: true, aspect: [1, 1] });
    if (!res.canceled && res.assets[0]) setPhoto(res.assets[0]);
  };
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const ready = !!name.trim() && picked.length > 0 && !busy;

  const create = async () => {
    if (!me || !ready) return;
    setBusy(true);
    try {
      const { id, failed } = await createGroupChat(
        me,
        name.trim().slice(0, 60),
        picked,
        photo
          ? async () => {
              const small = await preparePhoto(photo.uri, photo.width, photo.height, 512);
              return uploadPhoto("avatars", small);
            }
          : undefined
      );
      qc.invalidateQueries({ queryKey: groupChatsKey(me) });
      toast.show(
        failed ? `Group made. ${picked.length - failed} invited, ${failed} couldn't be.` : `Group made. Invites sent to ${picked.length}.`
      );
      router.replace({ pathname: "/group-chat/[id]", params: { id } });
    } catch (e) {
      toast.show(friendlyError(e), "error");
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.background }} behavior="padding">
      <View style={[styles.head, { paddingTop: insets.top + 6, borderColor: colors.border }]}>
        <BackButton />
        <Text variant="name" style={{ flex: 1 }}>
          New group
        </Text>
      </View>
      <View style={styles.top}>
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel="Add a group photo"
          onPress={choosePhoto}
          style={[styles.photo, { backgroundColor: colors.secondary }]}
        >
          {photo ? (
            <Image source={{ uri: photo.uri }} style={StyleSheet.absoluteFill} contentFit="cover" />
          ) : (
            <Icon name="Camera" size={22} color={colors.mutedForeground} />
          )}
        </PressableScale>
        <TextInput
          value={name}
          onChangeText={setName}
          placeholder="Group name"
          placeholderTextColor={colors.mutedForeground}
          selectionColor={colors.primary}
          maxLength={60}
          style={[styles.name, { color: colors.foreground, borderColor: colors.border }]}
        />
      </View>
      <View style={[styles.search, { backgroundColor: colors.secondary }]}>
        <Icon name="Search" size={17} color={colors.mutedForeground} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search friends"
          placeholderTextColor={colors.mutedForeground}
          selectionColor={colors.primary}
          style={[styles.searchInput, { color: colors.foreground }]}
        />
      </View>
      <Text variant="second" tone="muted" style={{ paddingHorizontal: space.page, marginBottom: 4 }}>
        {picked.length ? `${picked.length} picked` : "Pick the friends to add"}
      </Text>
      <FlatList
        style={{ flex: 1 }}
        data={shown}
        keyExtractor={(f) => f.id}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={
          friends.isLoading ? undefined : (
            <EmptyState
              icon="Users"
              title={query ? "No friends match" : "No friends yet"}
              body="Group chats are with your friends on Ember."
            />
          )
        }
        renderItem={({ item: f }) => {
          const on = picked.includes(f.id);
          return (
            <PressableScale
              scaleTo={0.985}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              onPress={() => toggle(f.id)}
              style={styles.friend}
            >
              <Avatar uri={f.avatar_url} name={f.full_name} size={44} />
              <Text variant="name" style={{ flex: 1 }} numberOfLines={1}>
                {f.full_name}
              </Text>
              <View
                style={[
                  styles.tick,
                  { borderColor: on ? colors.primary : colors.border, backgroundColor: on ? colors.primary : "transparent" },
                ]}
              >
                {on && <Icon name="Check" size={14} color={colors.primaryForeground} />}
              </View>
            </PressableScale>
          );
        }}
      />
      <View style={{ padding: space.page, paddingBottom: Math.max(insets.bottom, 12) }}>
        <Button label={busy ? "Making the group…" : "Create group"} onPress={create} disabled={!ready} loading={busy} full />
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  head: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 12,
    paddingBottom: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  top: { flexDirection: "row", alignItems: "center", gap: 12, padding: space.page },
  photo: { width: 60, height: 60, borderRadius: 30, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  name: { flex: 1, height: 48, borderBottomWidth: StyleSheet.hairlineWidth * 2, fontFamily: fonts.sans, fontSize: 17 },
  search: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginHorizontal: space.page,
    marginBottom: 10,
    borderRadius: 14,
    paddingHorizontal: 12,
    height: 42,
  },
  searchInput: { flex: 1, fontFamily: fonts.sans, fontSize: 15, paddingVertical: 0 },
  friend: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: space.page, paddingVertical: 8 },
  tick: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, alignItems: "center", justifyContent: "center" },
});
