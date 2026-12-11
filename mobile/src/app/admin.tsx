import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { shortTime } from "@shared/time";
import { Button } from "@/components/Button";
import { Chips } from "@/components/Chips";
import { EmptyState } from "@/components/EmptyState";
import { PersonRow } from "@/components/PersonRow";
import { Screen } from "@/components/Screen";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { friendlyError } from "@/lib/errors";
import { haptic } from "@/lib/haptics";
import { supabase } from "@/lib/supabase";
import { useTheme } from "@/theme/ThemeProvider";
import { fonts, radius, space } from "@/theme/tokens";

type Report = {
  id: string;
  reason: string;
  description: string | null;
  reported_id: string;
  reported_type: string;
  status: string;
  created_at: string;
};

/** Admin: today's numbers, then reports and the newest people under chips. Only admins can open it. */
export default function Admin() {
  const { colors } = useTheme();
  const toast = useToast();
  const qc = useQueryClient();
  const [tab, setTab] = useState<"reports" | "people">("reports");
  const stats = useQuery({
    queryKey: ["admin-stats"],
    queryFn: async () => {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const since = today.toISOString();
      const [users, posts, newUsers, postsToday] = await Promise.all([
        supabase.from("profiles").select("id", { count: "exact", head: true }),
        supabase.from("posts").select("id", { count: "exact", head: true }),
        supabase.from("profiles").select("id", { count: "exact", head: true }).gte("created_at", since),
        supabase.from("posts").select("id", { count: "exact", head: true }).gte("created_at", since),
      ]);
      return { users: users.count ?? 0, posts: posts.count ?? 0, newUsers: newUsers.count ?? 0, postsToday: postsToday.count ?? 0 };
    },
  });
  const reports = useQuery({
    queryKey: ["admin-reports"],
    queryFn: async () => {
      const { data } = await supabase.from("reports").select("*").order("created_at", { ascending: false }).limit(100);
      return (data ?? []) as Report[];
    },
  });
  const people = useQuery({
    queryKey: ["admin-people"],
    enabled: tab === "people",
    queryFn: async () => {
      const { data } = await supabase
        .from("profiles")
        .select("id, full_name, avatar_url, created_at")
        .order("created_at", { ascending: false })
        .limit(50);
      return data ?? [];
    },
  });

  const setStatus = async (r: Report, status: "resolved" | "dismissed") => {
    haptic.light();
    const { error } = await supabase.from("reports").update({ status }).eq("id", r.id);
    if (error) return toast.show(friendlyError(error), "error");
    qc.setQueryData<Report[]>(["admin-reports"], (l) => l?.map((x) => (x.id === r.id ? { ...x, status } : x)));
  };
  const removePost = async (r: Report) => {
    haptic.warning();
    const { error } = await supabase.from("posts").delete().eq("id", r.reported_id);
    if (error) return toast.show(friendlyError(error), "error");
    await setStatus(r, "resolved");
    toast.show("Post removed and report resolved");
  };

  const s = stats.data;
  const open = (reports.data ?? []).filter((r) => r.status === "pending" || r.status === "open");
  return (
    <Screen title="Admin" back padded>
      <View style={styles.stats}>
        {[
          ["People", s?.users],
          ["New today", s?.newUsers],
          ["Posts", s?.posts],
          ["Posts today", s?.postsToday],
        ].map(([label, n]) => (
          <View key={label as string} style={[styles.stat, { borderColor: colors.border }]}>
            <Text style={[styles.num, { color: colors.foreground }]}>{n ?? "–"}</Text>
            <Text variant="second" tone="muted">
              {label}
            </Text>
          </View>
        ))}
      </View>
      <View style={{ marginHorizontal: -space.page + 14, marginVertical: 12 }}>
        <Chips
          scroll={false}
          value={tab}
          onChange={setTab}
          options={[
            { value: "reports", label: open.length ? `Reports ${open.length}` : "Reports" },
            { value: "people", label: "Newest people" },
          ]}
        />
      </View>
      {tab === "reports" &&
        ((reports.data ?? []).length === 0 ? (
          <EmptyState icon="ShieldCheck" title="No reports" body="When someone reports a post or a person, it shows up here." />
        ) : (
          reports.data!.map((r) => (
            <View key={r.id} style={[styles.report, { borderColor: colors.border }]}>
              <Text variant="name">{r.reason}</Text>
              <Text variant="second" tone="muted">
                {r.reported_type} · {shortTime(r.created_at)} · {r.status}
              </Text>
              {!!r.description && <Text variant="body">{r.description}</Text>}
              {(r.status === "pending" || r.status === "open") && (
                <View style={styles.actions}>
                  {r.reported_type === "post" && (
                    <Button
                      label="View post"
                      variant="outline"
                      onPress={() => router.push({ pathname: "/post/[id]", params: { id: r.reported_id } })}
                    />
                  )}
                  {r.reported_type === "post" && <Button label="Remove post" variant="destructive" onPress={() => removePost(r)} />}
                  <Button label="Resolve" variant="soft" onPress={() => setStatus(r, "resolved")} />
                  <Button label="Dismiss" variant="soft" onPress={() => setStatus(r, "dismissed")} />
                </View>
              )}
            </View>
          ))
        ))}
      {tab === "people" &&
        (people.data ?? []).map((p) => (
          <PersonRow
            key={p.id}
            name={p.full_name ?? "Ember user"}
            second={`Joined ${shortTime(p.created_at)}`}
            avatar={p.avatar_url}
            onPress={() => router.push({ pathname: "/profile/[id]", params: { id: p.id } })}
          />
        ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  stats: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  stat: { width: "47%", flexGrow: 1, borderWidth: 1, borderRadius: radius.card, padding: 14, gap: 2 },
  num: { fontFamily: fonts.serif, fontSize: 28, lineHeight: 34 },
  report: { borderWidth: 1, borderRadius: radius.card, padding: 14, gap: 4, marginBottom: 10 },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 8 },
});
