import { useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { TextInput, View } from "react-native";
import { EmptyState } from "@/components/EmptyState";
import { PersonRow } from "@/components/PersonRow";
import { PressableScale } from "@/components/PressableScale";
import { Screen } from "@/components/Screen";
import { Skeleton } from "@/components/Skeleton";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { useFriends } from "@/lib/chats";
import { friendlyError } from "@/lib/errors";
import { useUserId } from "@/lib/session";
import { CLOSE_GREEN, setCloseFriend, useCloseFriends } from "@/lib/stories";
import { Icon } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { radius, space } from "@/theme/tokens";

/** Close friends: tick the friends who see the stories you share to Close friends. Nobody else sees this list. */
export default function CloseFriends() {
  const me = useUserId();
  const { colors } = useTheme();
  const toast = useToast();
  const qc = useQueryClient();
  const friends = useFriends(me);
  const close = useCloseFriends(me);
  const [search, setSearch] = useState("");
  const picked = close.data ?? new Set<string>();
  const list = useMemo(() => {
    const term = search.trim().toLowerCase();
    const all = (friends.data ?? []).filter((p) => !term || (p.full_name ?? "").toLowerCase().includes(term));
    // Your close friends first.
    return [...all].sort((a, b) => Number(picked.has(b.id)) - Number(picked.has(a.id)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [friends.data, search, close.data]);

  const toggle = async (id: string) => {
    if (!me) return;
    const on = !picked.has(id);
    const key = ["close-friends", me];
    qc.setQueryData<Set<string>>(key, (s) => {
      const next = new Set(s ?? []);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
    try {
      await setCloseFriend(me, id, on);
    } catch (e) {
      qc.invalidateQueries({ queryKey: key });
      toast.show(friendlyError(e), "error");
    }
  };

  return (
    <Screen title="Close friends" back padded>
      <Text variant="body" tone="muted" style={{ marginBottom: 12 }}>
        Stories you share to Close friends show only to the friends ticked here. Nobody is told
        they're on your list.
        {picked.size ? ` ${picked.size} ${picked.size === 1 ? "person" : "people"} so far.` : ""}
      </Text>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, height: 44, borderRadius: radius.field, backgroundColor: colors.secondary, marginBottom: 6 }}>
        <Icon name="Search" size={18} color={colors.mutedForeground} />
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search your friends"
          placeholderTextColor={colors.mutedForeground}
          style={{ flex: 1, color: colors.foreground, fontFamily: "Figtree-Regular", fontSize: 15 }}
        />
      </View>
      {friends.isLoading || close.isLoading ? (
        <View style={{ gap: 18, paddingVertical: 12 }}>
          {[0, 1, 2, 3].map((i) => (
            <View key={i} style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
              <Skeleton w={48} h={48} r={24} />
              <Skeleton w={160} h={13} />
            </View>
          ))}
        </View>
      ) : (friends.data ?? []).length === 0 ? (
        <EmptyState icon="Users" title="No friends yet" body="Once you have friends on Ember, you can pick your close friends here." />
      ) : (
        <View style={{ marginHorizontal: -space.page }}>
          {list.map((p) => {
            const on = picked.has(p.id);
            return (
              <PersonRow
                key={p.id}
                name={p.full_name ?? "Ember user"}
                avatar={p.avatar_url}
                size={48}
                onPress={() => toggle(p.id)}
                trailing={
                  <PressableScale
                    hitSlop={8}
                    onPress={() => toggle(p.id)}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: on }}
                    accessibilityLabel={`${p.full_name} is ${on ? "" : "not "}a close friend`}
                    style={{
                      width: 26,
                      height: 26,
                      borderRadius: 13,
                      borderWidth: 1.5,
                      alignItems: "center",
                      justifyContent: "center",
                      borderColor: on ? CLOSE_GREEN : colors.mutedForeground,
                      backgroundColor: on ? CLOSE_GREEN : "transparent",
                    }}
                  >
                    {on && <Icon name="Check" size={14} color="#fff" />}
                  </PressableScale>
                }
              />
            );
          })}
        </View>
      )}
    </Screen>
  );
}
