import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import Animated, { FadeInDown, FadeOut, LinearTransition } from "react-native-reanimated";
import { Button } from "@/components/Button";
import { Chips } from "@/components/Chips";
import { EmptyState } from "@/components/EmptyState";
import { PersonRow } from "@/components/PersonRow";
import { IconButton } from "@/components/IconButton";
import { Screen } from "@/components/Screen";
import { Skeleton } from "@/components/Skeleton";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { useFriends } from "@/lib/chats";
import { friendlyError } from "@/lib/errors";
import { useFriendActions, useRequests, useSuggestions } from "@/lib/people";
import { useUserId } from "@/lib/session";
import { ease, space, stagger } from "@/theme/tokens";

type Filter = "requests" | "suggestions" | "friends";

const mutualLine = (n?: number) => (n ? `${n} mutual friend${n === 1 ? "" : "s"}` : undefined);

/** Friends: requests first (Confirm, Delete), then people you may know, then your friends. */
export default function Friends() {
  const me = useUserId();
  const toast = useToast();
  const requests = useRequests(me);
  const suggestions = useSuggestions(me);
  const friends = useFriends(me);
  const actions = useFriendActions(me);
  const { tab } = useLocalSearchParams<{ tab?: Filter }>();
  const [filter, setFilter] = useState<Filter>(tab === "friends" || tab === "suggestions" ? tab : "requests");
  const [sent, setSent] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const open = (id: string) => router.push({ pathname: "/profile/[id]", params: { id } });

  const run = async (key: string, fn: () => Promise<void>, done?: string) => {
    setBusy(key);
    try {
      await fn();
      if (done) toast.show(done);
    } catch (e) {
      toast.show(friendlyError(e), "error");
    } finally {
      setBusy(null);
    }
  };

  const loading = (
    <View style={{ gap: 18, paddingVertical: 12 }}>
      {[0, 1, 2, 3].map((i) => (
        <View key={i} style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
          <Skeleton w={52} h={52} r={26} />
          <Skeleton w={160} h={13} />
        </View>
      ))}
    </View>
  );

  const reqs = requests.data ?? [];
  return (
    <Screen
      title="Friends"
      back
      padded
      actions={<IconButton icon="ScanLine" label="Scan a friend's code" onPress={() => router.push({ pathname: "/qr", params: { tab: "scan" } })} />}
    >
      <View style={{ marginHorizontal: -space.page + 14, marginBottom: 8 }}>
        <Chips
          value={filter}
          onChange={setFilter}
          options={[
            { value: "requests", label: reqs.length ? `Requests ${reqs.length}` : "Requests" },
            { value: "suggestions", label: "Suggestions" },
            { value: "friends", label: "Your friends" },
          ]}
        />
      </View>

      {filter === "requests" &&
        (requests.isLoading ? (
          loading
        ) : reqs.length === 0 ? (
          <EmptyState
            icon="UserPlus"
            title="No requests right now"
            body="When someone asks to be your friend, it shows up here."
            action={{ label: "See suggestions", onPress: () => setFilter("suggestions") }}
          />
        ) : (
          reqs.map((r, i) => (
            <Animated.View
              key={r.id}
              entering={FadeInDown.delay(stagger(i)).duration(340).easing(ease.out)}
              exiting={FadeOut.duration(180)}
              layout={LinearTransition.duration(260)}
            >
              <PersonRow
                name={r.person.full_name ?? "Ember user"}
                avatar={r.person.avatar_url}
                second={mutualLine(r.mutual)}
                size={52}
                onPress={() => open(r.person.id)}
                trailing={
                  <View style={{ flexDirection: "row", gap: 8 }}>
                    <Button
                      label="Confirm"
                      loading={busy === r.id}
                      onPress={() => run(r.id, () => actions.accept(r.id, r.person.id), "You're friends now")}
                    />
                    <Button label="Delete" variant="soft" onPress={() => run(r.id + "x", () => actions.remove(r.id, r.person.id))} />
                  </View>
                }
              />
            </Animated.View>
          ))
        ))}

      {filter === "suggestions" &&
        (suggestions.isLoading ? (
          loading
        ) : (suggestions.data ?? []).length === 0 ? (
          <EmptyState icon="Users" title="No suggestions yet" body="As more people join, you'll see people you may know here." />
        ) : (
          suggestions.data!.map((p, i) => (
            <Animated.View key={p.id} entering={FadeInDown.delay(stagger(i)).duration(340).easing(ease.out)}>
              <PersonRow
                name={p.full_name ?? "Ember user"}
                avatar={p.avatar_url}
                second={mutualLine(p.mutual)}
                size={52}
                onPress={() => open(p.id)}
                trailing={
                  sent.has(p.id) ? (
                    <Text variant="second" tone="muted">
                      Requested
                    </Text>
                  ) : (
                    <Button
                      label="Add friend"
                      icon="UserPlus"
                      loading={busy === p.id}
                      onPress={() =>
                        run(p.id, async () => {
                          await actions.request(p.id);
                          setSent((s) => new Set(s).add(p.id));
                        })
                      }
                    />
                  )
                }
              />
            </Animated.View>
          ))
        ))}

      {filter === "friends" &&
        (friends.isLoading ? (
          loading
        ) : (friends.data ?? []).length === 0 ? (
          <EmptyState
            icon="Users"
            title="No friends yet"
            body="Add people you know, and they'll show up here."
            action={{ label: "See suggestions", onPress: () => setFilter("suggestions") }}
          />
        ) : (
          friends.data!.map((p, i) => (
            <Animated.View key={p.id} entering={FadeInDown.delay(stagger(i)).duration(340).easing(ease.out)}>
              <PersonRow name={p.full_name ?? "Ember user"} avatar={p.avatar_url} size={52} onPress={() => open(p.id)} />
            </Animated.View>
          ))
        ))}
    </Screen>
  );
}
