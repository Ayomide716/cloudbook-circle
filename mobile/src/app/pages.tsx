import { router } from "expo-router";
import { View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { Button } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { LoadError } from "@/components/LoadError";
import { PersonRow } from "@/components/PersonRow";
import { IconButton } from "@/components/IconButton";
import { Screen } from "@/components/Screen";
import { Skeleton } from "@/components/Skeleton";
import { useFollow } from "@/lib/follow";
import { usePages } from "@/lib/places";
import { useUserId } from "@/lib/session";
import { ease, stagger } from "@/theme/tokens";

/** Pages: businesses, creators and causes. Follow from the list or the page. */
export default function Pages() {
  const me = useUserId();
  const q = usePages(me);
  const follow = useFollow();
  return (
    <Screen
      title="Pages"
      back
      padded
      actions={
        <IconButton icon="Plus" label="Create page" onPress={() => router.push({ pathname: "/create/[kind]", params: { kind: "page" } })} />
      }
    >
      {q.isLoading ? (
        <View style={{ gap: 16 }}>
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} w="100%" h={52} r={12} />
          ))}
        </View>
      ) : q.isError ? (
        <LoadError onRetry={() => q.refetch()} />
      ) : (q.data ?? []).length === 0 ? (
        <EmptyState icon="Flag" title="No pages yet" body="Pages for businesses, creators and causes show up here." />
      ) : (
        q.data!.map((p, i) => (
          <Animated.View key={p.id} entering={FadeInDown.delay(stagger(i)).duration(320).easing(ease.out)}>
            <PersonRow
              name={p.name}
              second={[p.category, `${p.followers_count ?? 0} followers`].filter(Boolean).join(" · ")}
              avatar={p.avatar_url}
              size={52}
              onPress={() => router.push({ pathname: "/page/[id]", params: { id: p.id } })}
              trailing={
                p.owner_id === me ? undefined : (
                  <Button label={p.following ? "Following" : "Follow"} variant={p.following ? "soft" : "ink"} onPress={() => follow(p)} />
                )
              }
            />
          </Animated.View>
        ))
      )}
    </Screen>
  );
}
