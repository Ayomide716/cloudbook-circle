import { router, useLocalSearchParams } from "expo-router";
import { View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { EmptyState } from "@/components/EmptyState";
import { PersonRow } from "@/components/PersonRow";
import { Screen } from "@/components/Screen";
import { Skeleton } from "@/components/Skeleton";
import { useMutualFriends, useProfile } from "@/lib/people";
import { ease, space, stagger } from "@/theme/tokens";

/** The friends you share with someone. */
export default function MutualFriends() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const person = useProfile(id).data;
  const mutual = useMutualFriends(id);
  const list = mutual.data ?? [];
  const first = person?.full_name?.split(" ")[0];
  return (
    <Screen title="Mutual friends" back padded>
      {mutual.isLoading || !mutual.data ? (
        <View style={{ gap: 18, paddingVertical: 12 }}>
          {[0, 1, 2].map((i) => (
            <View key={i} style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
              <Skeleton w={52} h={52} r={26} />
              <Skeleton w={160} h={13} />
            </View>
          ))}
        </View>
      ) : list.length === 0 ? (
        <EmptyState icon="Users" title="No mutual friends" body={first ? `You and ${first} don't share any friends yet.` : "You don't share any friends yet."} />
      ) : (
        <View style={{ marginHorizontal: -space.page }}>
          {list.map((p, i) => (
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
      )}
    </Screen>
  );
}
