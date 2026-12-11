import { useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { Chips } from "@/components/Chips";
import { EmptyState } from "@/components/EmptyState";
import { LoadError } from "@/components/LoadError";
import { Screen } from "@/components/Screen";
import { Skeleton } from "@/components/Skeleton";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { friendlyError } from "@/lib/errors";
import { haptic } from "@/lib/haptics";
import { groupMeta, joinGroup, useGroups, type GroupCard } from "@/lib/places";
import { useUserId } from "@/lib/session";
import { Icon } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { ease, space, stagger } from "@/theme/tokens";

/** Groups: yours, then ones to discover, each a card with one clear action. */
export default function Groups() {
  const me = useUserId();
  const { colors } = useTheme();
  const toast = useToast();
  const qc = useQueryClient();
  const q = useGroups(me);
  const [tab, setTab] = useState<"mine" | "discover">("mine");
  const [busy, setBusy] = useState<string | null>(null);
  const list = (q.data ?? []).filter((g) => (tab === "mine" ? g.member : !g.member));

  const join = async (g: GroupCard) => {
    setBusy(g.id);
    haptic.light();
    try {
      await joinGroup(me!, g);
      toast.show(g.is_private ? "Request sent. An admin will let you in." : `You joined ${g.name}`);
      qc.invalidateQueries({ queryKey: ["groups", me] });
    } catch (e) {
      toast.show(friendlyError(e), "error");
    } finally {
      setBusy(null);
    }
  };

  return (
    <Screen title="Groups" back>
      <View style={{ marginHorizontal: -space.page + 14, marginBottom: 10 }}>
        <Chips
          scroll={false}
          value={tab}
          onChange={setTab}
          options={[
            { value: "mine", label: "Your groups" },
            { value: "discover", label: "Discover" },
          ]}
        />
      </View>
      {q.isLoading ? (
        <View style={{ gap: 12 }}>
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} w="100%" h={200} r={16} />
          ))}
        </View>
      ) : q.isError ? (
        <LoadError onRetry={() => q.refetch()} />
      ) : list.length === 0 ? (
        tab === "mine" ? (
          <EmptyState
            icon="UsersRound"
            title="No groups yet"
            body="Join a group to see its posts and people here."
            action={{ label: "Discover groups", onPress: () => setTab("discover") }}
          />
        ) : (
          <EmptyState icon="Compass" title="Nothing new to join" body="You're in every group there is. New ones show up here." />
        )
      ) : (
        <View style={{ gap: 12 }}>
          {list.map((g, i) => (
            <Animated.View key={g.id} entering={FadeInDown.delay(stagger(i)).duration(340).easing(ease.out)}>
              <Card
                image={g.image_url}
                placeholder={<Icon name="UsersRound" size={30} color={colors.mutedForeground} />}
                onPress={() => router.push({ pathname: "/group/[id]", params: { id: g.id } })}
              >
                <Text variant="sectionTitle" numberOfLines={1}>
                  {g.name}
                </Text>
                <Text variant="second" tone="muted">
                  {groupMeta(g)}
                </Text>
                {!g.member && (
                  <View style={{ marginTop: 8 }}>
                    {g.requested ? (
                      <Text variant="second" tone="muted">
                        Request sent
                      </Text>
                    ) : (
                      <Button
                        label={g.is_private ? "Ask to join" : "Join"}
                        icon="UserPlus"
                        variant="soft"
                        full
                        loading={busy === g.id}
                        onPress={() => join(g)}
                      />
                    )}
                  </View>
                )}
              </Card>
            </Animated.View>
          ))}
        </View>
      )}
    </Screen>
  );
}
