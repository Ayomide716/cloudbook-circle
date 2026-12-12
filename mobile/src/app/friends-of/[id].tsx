import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { Chips } from "@/components/Chips";
import { EmptyState } from "@/components/EmptyState";
import { PersonRow } from "@/components/PersonRow";
import { Screen } from "@/components/Screen";
import { Skeleton } from "@/components/Skeleton";
import { useFriendStats, useFriendsList, useMutualFriends, useProfile, type Person } from "@/lib/people";
import { ease, space, stagger } from "@/theme/tokens";

type Tab = "all" | "mutual";

/**
 * Someone's friends: all of them if their privacy setting lets you see them, and the friends
 * you share with them, which everyone can see.
 */
export default function FriendsOf() {
  const { id, tab } = useLocalSearchParams<{ id: string; tab?: Tab }>();
  const person = useProfile(id).data;
  const stats = useFriendStats(id);
  const list = useFriendsList(id);
  const mutual = useMutualFriends(id);
  const first = person?.full_name?.split(" ")[0] ?? "This person";
  const [view, setView] = useState<Tab>(tab === "mutual" ? "mutual" : "all");
  // A private list opens on the friends you share.
  useEffect(() => {
    if (!tab && list.data && !list.data.allowed) setView("mutual");
  }, [tab, list.data]);

  const mutualCount = stats.data?.mutualIds.length ?? 0;
  const rows = (people: Person[]) => (
    <View style={{ marginHorizontal: -space.page }}>
      {people.map((p, i) => (
        <Animated.View key={p.id} entering={FadeInDown.delay(stagger(Math.min(i, 8))).duration(300).easing(ease.out)}>
          <PersonRow
            name={p.full_name ?? "Ember user"}
            avatar={p.avatar_url}
            size={52}
            onPress={() => router.push({ pathname: "/profile/[id]", params: { id: p.id } })}
          />
        </Animated.View>
      ))}
    </View>
  );
  const loading = (
    <View style={{ gap: 18, paddingVertical: 12 }}>
      {[0, 1, 2].map((i) => (
        <View key={i} style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
          <Skeleton w={52} h={52} r={26} />
          <Skeleton w={160} h={13} />
        </View>
      ))}
    </View>
  );

  return (
    <Screen title={person?.full_name ? `${first}'s friends` : "Friends"} back padded>
      <View style={{ marginHorizontal: -space.page + 14, marginBottom: 8 }}>
        <Chips
          value={view}
          onChange={setView}
          options={[
            { value: "all", label: stats.data ? `All ${stats.data.count}` : "All" },
            { value: "mutual", label: mutualCount ? `Mutual ${mutualCount}` : "Mutual" },
          ]}
        />
      </View>
      {view === "all" ? (
        !list.data ? (
          loading
        ) : !list.data.allowed ? (
          <EmptyState
            icon="Lock"
            title={`${first}'s friends list is private`}
            body={
              list.data.visibility === "friends"
                ? `Only ${first}'s friends can see it. You can still see the friends you share.`
                : list.data.visibility === "only_me"
                  ? `Only ${first} can see it. You can still see the friends you share.`
                  : "You can still see the friends you share."
            }
            action={mutualCount ? { label: "See mutual friends", onPress: () => setView("mutual") } : undefined}
          />
        ) : list.data.people.length === 0 ? (
          <EmptyState icon="Users" title="No friends yet" body={`When ${first} adds friends, they show up here.`} />
        ) : (
          rows(list.data.people)
        )
      ) : !mutual.data ? (
        loading
      ) : mutual.data.length === 0 ? (
        <EmptyState icon="Users" title="No mutual friends" body={`You and ${first} don't share any friends yet.`} />
      ) : (
        rows(mutual.data)
      )}
    </Screen>
  );
}
