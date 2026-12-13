import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { useAnimatedStyle, withTiming } from "react-native-reanimated";
import { supabase } from "@/lib/supabase";
import { useTheme } from "@/theme/ThemeProvider";
import { ease, radius } from "@/theme/tokens";
import { PressableScale } from "../PressableScale";
import { Text } from "../Text";
import { useToast } from "../Toast";
import { friendlyError } from "@/lib/errors";

type Poll = { id: string; question: string; options: string[] };

/**
 * A poll: tap an option to vote; once you've voted, each option fills to its share. Tap another
 * option to change your vote, or yours again to take it back. Votes from others show as they come.
 */
export function PollView({ poll, userId }: { poll: Poll; userId: string }) {
  const { colors } = useTheme();
  const qc = useQueryClient();
  const toast = useToast();
  const key = ["poll", poll.id];
  const { data } = useQuery({
    queryKey: key,
    queryFn: async () => {
      const { data, error } = await supabase.from("poll_votes").select("option_index, user_id").eq("poll_id", poll.id);
      if (error) throw error;
      return data;
    },
  });
  const votes = data ?? [];
  const mine = votes.find((v) => v.user_id === userId)?.option_index ?? null;
  const total = votes.length;

  // Live: a vote anyone casts, changes or takes back.
  useEffect(() => {
    const ch = supabase
      .channel(`poll-${poll.id}-${Math.random().toString(36).slice(2, 8)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "poll_votes", filter: `poll_id=eq.${poll.id}` }, () =>
        qc.invalidateQueries({ queryKey: ["poll", poll.id] })
      )
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [poll.id, qc]);

  const busy = useRef(false);
  const vote = async (i: number) => {
    if (busy.current) return;
    busy.current = true;
    const others = votes.filter((v) => v.user_id !== userId);
    const takeBack = mine === i;
    qc.setQueryData(key, takeBack ? others : [...others, { option_index: i, user_id: userId }]);
    const { error } = takeBack
      ? await supabase.from("poll_votes").delete().eq("poll_id", poll.id).eq("user_id", userId)
      : mine !== null
        ? await supabase.from("poll_votes").update({ option_index: i }).eq("poll_id", poll.id).eq("user_id", userId)
        : await supabase.from("poll_votes").insert({ poll_id: poll.id, option_index: i, user_id: userId });
    busy.current = false;
    if (error) toast.show(friendlyError(error), "error");
    else if (takeBack) toast.show("Vote taken back");
    qc.invalidateQueries({ queryKey: key });
  };
  return (
    <View style={[styles.box, { borderColor: colors.border }]}>
      <Text variant="name" style={{ marginBottom: 10 }}>
        {poll.question}
      </Text>
      {poll.options.map((o, i) => {
        const n = votes.filter((v) => v.option_index === i).length;
        const share = total ? n / total : 0;
        return (
          <PressableScale
            key={i}
            onPress={() => vote(i)}
            accessibilityHint={mine === i ? "Tap to take back your vote" : mine !== null ? "Tap to change your vote" : undefined}
            scaleTo={0.98}
            style={[styles.option, { borderColor: mine === i ? colors.foreground : colors.border }]}
          >
            {mine !== null && <Fill share={share} color={mine === i ? colors.accent : colors.secondary} />}
            <Text variant="body" style={{ flex: 1, fontFamily: mine === i ? "Figtree-SemiBold" : "Figtree-Regular" }}>
              {o}
            </Text>
            {mine !== null && (
              <Text variant="second" tone="muted">
                {Math.round(share * 100)}%
              </Text>
            )}
          </PressableScale>
        );
      })}
      <Text variant="second" tone="muted" style={{ marginTop: 4 }}>
        {total} {total === 1 ? "vote" : "votes"}
        {mine !== null ? " · Tap another to change, or yours to take it back" : ""}
      </Text>
    </View>
  );
}

function Fill({ share, color }: { share: number; color: string }) {
  const st = useAnimatedStyle(() => ({ width: withTiming(`${Math.round(share * 100)}%`, { duration: 460, easing: ease.out }) }), [share]);
  return <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: color, right: undefined }, st]} />;
}

const styles = StyleSheet.create({
  box: { marginTop: 10, borderWidth: 1, borderRadius: radius.card, padding: 14 },
  option: {
    minHeight: 44,
    borderRadius: radius.field,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    marginBottom: 8,
    overflow: "hidden",
  },
});
