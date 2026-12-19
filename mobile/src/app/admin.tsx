import { AdSettingsSection, AdsReview } from "@/components/admin/AdsAdmin";
import { VerifyAdmin } from "@/components/admin/VerifyAdmin";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { shortTime } from "@shared/time";
import { Avatar } from "@/components/Avatar";
import { Button } from "@/components/Button";
import { Chips } from "@/components/Chips";
import { useConfirm } from "@/components/Confirm";
import { EmptyState } from "@/components/EmptyState";
import { PersonRow } from "@/components/PersonRow";
import { PressableScale } from "@/components/PressableScale";
import { Screen } from "@/components/Screen";
import { MoveMediaCard, PushTestCard, StorageTestCard } from "@/components/admin/AdminTools";
import {
  AdminLogList,
  AnnouncementsSection,
  BannedWordsSection,
  HeldList,
  PeopleSearch,
  TeamSection,
  openPerson,
} from "@/components/admin/Moderation";
import { fetchHeld, useStaff } from "@/lib/admin";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { friendlyError } from "@/lib/errors";
import { openProfile } from "@/lib/nav";
import { supabase } from "@/lib/supabase";
import { Icon } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { fonts, radius, space } from "@/theme/tokens";

type Person = { id: string; full_name: string | null; avatar_url: string | null };
type Report = {
  id: string;
  reporter_id: string;
  reason: string;
  description: string | null;
  reported_id: string;
  reported_type: string;
  status: string;
  created_at: string;
};
/** What a report is about, looked up so the admin sees who and what without opening it. */
type Target = { owner: Person | null; text: string | null; missing: boolean };
type Usage = {
  db_bytes: number;
  db_limit_bytes: number;
  monthly_users: number;
  monthly_users_limit: number;
  largest_tables: { name: string; bytes: number }[];
};

const TYPE: Record<string, string> = { post: "Post", reel: "Reel", profile: "Person", comment: "Comment" };
const STATUS: Record<string, string> = { pending: "Open", open: "Open", resolved: "Resolved", dismissed: "Dismissed" };
const mb = (b: number) => `${(b / 1024 / 1024).toFixed(b > 100 * 1024 * 1024 ? 0 : 1)} MB`;
const isOpen = (r: Report) => r.status === "pending" || r.status === "open";

/**
 * Admin, as on the web: today's numbers, the reports (who reported what, whose it is, and what
 * to do about it: view, take it down, resolve or dismiss), the newest people, and Supabase usage.
 */
export default function Admin() {
  const { colors } = useTheme();
  const toast = useToast();
  const confirm = useConfirm();
  const qc = useQueryClient();
  // Opened from an admin alert: straight to Ads (with that ad) or the reports.
  const params = useLocalSearchParams<{ tab?: string; ad?: string }>();
  const [tab, setTab] = useState<"open" | "all" | "held" | "people" | "ads" | "verify" | "log">(params.tab === "ads" ? "ads" : "open");
  useEffect(() => {
    if (params.tab === "ads" || params.tab === "open") setTab(params.tab);
  }, [params.tab, params.ad]);
  const { admin } = useStaff();
  const heldCount = useQuery({ queryKey: ["admin-held"], queryFn: fetchHeld, retry: false }).data?.length ?? 0;

  const stats = useQuery({
    queryKey: ["admin-stats"],
    queryFn: async () => {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const since = today.toISOString();
      const [users, posts, newUsers, active, postsToday] = await Promise.all([
        supabase.from("profiles").select("id", { count: "exact", head: true }),
        supabase.from("posts").select("id", { count: "exact", head: true }),
        supabase.from("profiles").select("id", { count: "exact", head: true }).gte("created_at", since),
        supabase.rpc("admin_active_since" as never, { _since: since } as never),
        supabase.from("posts").select("id", { count: "exact", head: true }).gte("created_at", since),
      ]);
      return {
        users: users.count ?? 0,
        posts: posts.count ?? 0,
        newUsers: newUsers.count ?? 0,
        active: Number((active as { data: unknown }).data ?? 0) || 0,
        postsToday: postsToday.count ?? 0,
      };
    },
  });

  const reports = useQuery({
    queryKey: ["admin-reports"],
    queryFn: async () => {
      const { data, error } = await supabase.from("reports").select("*").order("created_at", { ascending: false }).limit(100);
      if (error) throw error;
      const list = (data ?? []) as Report[];
      // Who reported, and what each report is about, in a few lookups for the whole list.
      const ids = (t: string) => list.filter((r) => r.reported_type === t).map((r) => r.reported_id);
      const postIds = ids("post");
      const reelIds = ids("reel");
      const [postRows, reelRows] = await Promise.all([
        postIds.length ? supabase.from("posts").select("id, user_id, content").in("id", postIds) : null,
        reelIds.length ? supabase.from("reels").select("id, user_id, caption").in("id", reelIds) : null,
      ]);
      const posts = new Map((postRows?.data ?? []).map((p) => [p.id, { user_id: p.user_id, text: p.content as string | null }]));
      const reels = new Map((reelRows?.data ?? []).map((p) => [p.id, { user_id: p.user_id, text: p.caption as string | null }]));
      const peopleIds = new Set<string>();
      list.forEach((r) => {
        peopleIds.add(r.reporter_id);
        if (r.reported_type === "profile") peopleIds.add(r.reported_id);
      });
      posts.forEach((p) => peopleIds.add(p.user_id));
      reels.forEach((p) => peopleIds.add(p.user_id));
      const { data: profs } = peopleIds.size
        ? await supabase
            .from("profiles")
            .select("id, full_name, avatar_url")
            .in("id", [...peopleIds])
        : { data: [] as Person[] };
      const who = new Map((profs ?? []).map((p) => [p.id, p as Person]));
      const target = (r: Report): Target => {
        const item =
          r.reported_type === "post" ? posts.get(r.reported_id) : r.reported_type === "reel" ? reels.get(r.reported_id) : undefined;
        if (r.reported_type === "post" || r.reported_type === "reel") {
          return { owner: item ? (who.get(item.user_id) ?? null) : null, text: item?.text ?? null, missing: !item };
        }
        if (r.reported_type === "profile") {
          const p = who.get(r.reported_id) ?? null;
          return { owner: p, text: null, missing: !p };
        }
        return { owner: null, text: null, missing: false };
      };
      return list.map((r) => ({ ...r, reporter: who.get(r.reporter_id) ?? null, target: target(r) }));
    },
  });

  const people = useQuery({
    queryKey: ["admin-people"],
    enabled: tab === "people",
    queryFn: async () => {
      const { data } = await supabase
        .from("profiles")
        .select("id, full_name, avatar_url, created_at, is_verified")
        .order("created_at", { ascending: false })
        .limit(50);
      return data ?? [];
    },
  });

  const usage = useQuery({
    queryKey: ["admin-usage"],
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_usage" as never);
      if (error || !data) throw error ?? new Error("No usage");
      return data as unknown as Usage;
    },
  });

  // Which relay calls use, read from turn-credentials (only the server names, never the login).
  const relay = useQuery({
    queryKey: ["admin-relay"],
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.functions.invoke<{ iceServers?: { urls: string | string[] }[] }>("turn-credentials");
      if (error) throw error;
      const urls = (data?.iceServers ?? []).flatMap((s) => (Array.isArray(s.urls) ? s.urls : [s.urls]));
      if (urls.some((u) => u.includes("cloudflare.com") && u.startsWith("turn"))) return "Cloudflare";
      if (urls.some((u) => u.includes("metered.ca") && u.startsWith("turn"))) return "Metered";
      return "None (the free public relay)";
    },
  });

  type Row = NonNullable<typeof reports.data>[number];
  const setStatus = async (r: Row, status: "resolved" | "dismissed") => {
    const { error } = await supabase.from("reports").update({ status }).eq("id", r.id);
    if (error) return toast.show(friendlyError(error), "error");
    qc.setQueryData<Row[]>(["admin-reports"], (l) => l?.map((x) => (x.id === r.id ? { ...x, status } : x)));
  };

  // Taking down a reported post or reel removes it for everyone and resolves the report.
  const takeDown = async (r: Row) => {
    const what = r.reported_type === "reel" ? "reel" : "post";
    const owner = r.target.owner?.full_name;
    const yes = await confirm({
      title: `Take down this ${what}?`,
      body: `It's removed for everyone${owner ? `, including ${owner}` : ""}. This can't be undone.`,
      confirm: "Take down",
      danger: true,
    });
    if (!yes) return;
    const { error, count } = await supabase
      .from(what === "reel" ? "reels" : "posts")
      .delete({ count: "exact" })
      .eq("id", r.reported_id);
    if (error) return toast.show(friendlyError(error), "error");
    if (!count) return toast.show("Couldn't take it down. Run the admin takedown database update first.", "error");
    await setStatus(r, "resolved");
    qc.invalidateQueries({ queryKey: ["admin-reports"] });
    qc.invalidateQueries({ queryKey: ["feed"] });
    qc.invalidateQueries({ queryKey: ["reels"] });
    toast.show(`The ${what} is down and the report is resolved`);
  };

  const s = stats.data;
  const all = reports.data ?? [];
  const openCount = all.filter(isOpen).length;
  const shown = tab === "open" ? all.filter(isOpen) : all;

  return (
    <Screen title="Admin" back padded>
      <Text style={styles.section}>Today</Text>
      <View style={styles.stats}>
        {[
          ["New people", s?.newUsers, s ? `${s.users.toLocaleString()} in total` : ""],
          ["Active", s?.active, "Opened Ember"],
          ["Posts", s?.postsToday, s ? `${s.posts.toLocaleString()} in total` : ""],
          ["Open reports", reports.data ? openCount : undefined, `${all.length} in total`],
        ].map(([label, n, note]) => (
          <View key={label as string} style={[styles.stat, { borderColor: colors.border, backgroundColor: colors.card }]}>
            <Text variant="second" tone="muted">
              {label}
            </Text>
            <Text style={[styles.num, { color: colors.foreground }]}>{n ?? "–"}</Text>
            <Text variant="second" tone="muted" style={{ fontSize: 12 }}>
              {note}
            </Text>
          </View>
        ))}
      </View>

      <View style={{ marginHorizontal: -space.page, marginTop: 18, marginBottom: 12 }}>
        <Chips
          value={tab}
          onChange={setTab}
          options={[
            { value: "open", label: openCount ? `Open reports · ${openCount}` : "Open reports" },
            { value: "all", label: "All reports" },
            { value: "held", label: heldCount ? `Held · ${heldCount}` : "Held" },
            { value: "people", label: "People" },
            ...(admin ? [{ value: "ads" as const, label: "Ads" }] : []),
            ...(admin ? [{ value: "verify" as const, label: "Verify" }] : []),
            { value: "log", label: "Admin log" },
          ]}
        />
      </View>

      {tab === "held" && <HeldList />}
      {tab === "log" && <AdminLogList />}
      {tab === "people" && <PeopleSearch />}
      {tab === "ads" && <AdsReview openId={params.ad} />}
      {tab === "verify" && <VerifyAdmin />}

      {(tab === "open" || tab === "all") &&
        (shown.length === 0 ? (
          <EmptyState
            icon="ShieldCheck"
            title="No reports to review"
            body="When someone reports a post, reel or person, it shows up here."
          />
        ) : (
          shown.map((r) => (
            <View key={r.id} style={[styles.card, { borderColor: colors.border, backgroundColor: colors.card }]}>
              <View style={styles.chipsRow}>
                <View style={[styles.tag, { backgroundColor: isOpen(r) ? "hsla(15, 52%, 43%, 0.12)" : colors.secondary }]}>
                  <Text style={styles.tagText} color={isOpen(r) ? colors.primary : colors.mutedForeground}>
                    {STATUS[r.status] ?? r.status}
                  </Text>
                </View>
                <View style={[styles.tag, { backgroundColor: colors.secondary }]}>
                  <Text style={styles.tagText} color={colors.mutedForeground}>
                    {TYPE[r.reported_type] ?? r.reported_type}
                  </Text>
                </View>
                <Text variant="second" tone="muted" style={{ fontSize: 12 }}>
                  {shortTime(r.created_at)}
                </Text>
              </View>

              <Text variant="name" style={{ fontSize: 15 }}>
                {r.reason}
              </Text>
              {!!r.description && (
                <Text variant="body" tone="muted">
                  {r.description}
                </Text>
              )}

              {/* What was reported, and whose it is. */}
              <View style={[styles.target, { backgroundColor: colors.secondary }]}>
                {r.target.missing ? (
                  <Text variant="second" tone="muted">
                    {r.reported_type === "profile" ? "This account no longer exists." : "Already removed."}
                  </Text>
                ) : (
                  <>
                    {r.target.owner && (
                      <PressableScale scaleTo={0.98} onPress={() => openPerson(r.target.owner!.id)} style={styles.owner}>
                        <Avatar uri={r.target.owner.avatar_url} name={r.target.owner.full_name} size={26} />
                        <Text variant="name" style={{ fontSize: 14, flexShrink: 1 }} numberOfLines={1}>
                          {r.target.owner.full_name ?? "Ember user"}
                        </Text>
                        <Icon name="ChevronRight" size={14} color={colors.mutedForeground} />
                      </PressableScale>
                    )}
                    {!!r.target.text && (
                      <Text variant="body" numberOfLines={3}>
                        {r.target.text}
                      </Text>
                    )}
                  </>
                )}
              </View>

              <Text variant="second" tone="muted" style={{ fontSize: 12.5 }}>
                Reported by{" "}
                <Text
                  variant="second"
                  style={{ fontFamily: fonts.sansSemiBold, fontSize: 12.5 }}
                  onPress={() => openProfile(r.reporter_id)}
                >
                  {r.reporter?.full_name ?? "someone"}
                </Text>
              </Text>

              <View style={styles.actions}>
                {!r.target.missing && r.reported_type === "post" && (
                  <Button
                    label="View"
                    variant="outline"
                    onPress={() => router.push({ pathname: "/post/[id]", params: { id: r.reported_id } })}
                  />
                )}
                {!r.target.missing && r.reported_type === "profile" && (
                  <Button label="View" variant="outline" onPress={() => openProfile(r.reported_id)} />
                )}
                {isOpen(r) && !r.target.missing && (r.reported_type === "post" || r.reported_type === "reel") && (
                  <Button label="Take down" variant="destructive" onPress={() => takeDown(r)} />
                )}
                {isOpen(r) && (
                  <>
                    <Button label="Resolve" variant="soft" onPress={() => setStatus(r, "resolved")} />
                    <Button label="Dismiss" variant="soft" onPress={() => setStatus(r, "dismissed")} />
                  </>
                )}
              </View>
            </View>
          ))
        ))}

      {tab === "people" &&
        (people.data ?? []).map((p) => (
          <PersonRow
            key={p.id}
            name={p.full_name ?? "Ember user"}
            second={`Joined ${shortTime(p.created_at)}${p.is_verified ? " · Verified" : ""}`}
            avatar={p.avatar_url}
            onPress={() => openPerson(p.id)}
          />
        ))}

      {admin && (
        <>
          <Text style={[styles.section, { marginTop: 26 }]}>Ads: payment and price</Text>
          <AdSettingsSection />
        </>
      )}
      {admin && (
        <>
          <Text style={[styles.section, { marginTop: 26 }]}>Announcements</Text>
          <AnnouncementsSection />
        </>
      )}
      <Text style={[styles.section, { marginTop: 26 }]}>Banned words</Text>
      <BannedWordsSection canEdit={admin} />
      {admin && (
        <>
          <Text style={[styles.section, { marginTop: 26 }]}>Team</Text>
          <TeamSection />
        </>
      )}

      {admin && (
        <>
          <Text style={[styles.section, { marginTop: 26 }]}>Tools</Text>
          <View style={[styles.card, { borderColor: colors.border, backgroundColor: colors.card }]}>
            <Text variant="name" style={{ fontSize: 15 }}>
              Supabase usage (free plan)
            </Text>
            {usage.isError ? (
              <Text variant="second" tone="muted">
                Couldn't read usage. Run the usage alerts database update to see it here.
              </Text>
            ) : !usage.data ? (
              <Text variant="second" tone="muted">
                Reading…
              </Text>
            ) : (
              <>
                <Meter
                  label="Database"
                  used={usage.data.db_bytes}
                  limit={usage.data.db_limit_bytes}
                  text={`${mb(usage.data.db_bytes)} of ${mb(usage.data.db_limit_bytes)}`}
                />
                <Meter
                  label="People signed in this month"
                  used={usage.data.monthly_users}
                  limit={usage.data.monthly_users_limit}
                  text={`${usage.data.monthly_users.toLocaleString()} of ${usage.data.monthly_users_limit.toLocaleString()}`}
                />
                {usage.data.largest_tables.length > 0 && (
                  <Text variant="second" tone="muted" style={{ fontSize: 12 }}>
                    Biggest:{" "}
                    {usage.data.largest_tables
                      .slice(0, 3)
                      .map((t) => `${t.name} ${mb(t.bytes)}`)
                      .join(" · ")}
                  </Text>
                )}
              </>
            )}
          </View>
          <View style={[styles.card, styles.webRow, { borderColor: colors.border, backgroundColor: colors.card }]}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text variant="name" style={{ fontSize: 15 }}>
                Call relay
              </Text>
              <Text variant="second" tone="muted">
                {relay.isLoading ? "Checking…" : relay.isError ? "Couldn't check the relay." : `Calls go through: ${relay.data}`}
              </Text>
            </View>
            <Icon
              name={relay.data === "Cloudflare" ? "CheckCircle" : "Phone"}
              size={18}
              color={relay.data === "Cloudflare" ? colors.primary : colors.mutedForeground}
            />
          </View>
          <PushTestCard />
          <StorageTestCard />
          <MoveMediaCard />
        </>
      )}
    </Screen>
  );
}

function Meter({ label, used, limit, text }: { label: string; used: number; limit: number; text: string }) {
  const { colors } = useTheme();
  const pct = limit ? Math.min(100, Math.round((used / limit) * 100)) : 0;
  const tone = pct >= 80 ? colors.destructive : pct >= 60 ? "#D97706" : colors.primary;
  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        <Text variant="second">{label}</Text>
        <Text variant="second" tone="muted">
          {text}
        </Text>
      </View>
      <View style={[styles.track, { backgroundColor: colors.secondary }]}>
        <View style={{ width: `${Math.max(pct, 2)}%`, height: "100%", borderRadius: 4, backgroundColor: tone }} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { fontFamily: fonts.serif, fontSize: 20, lineHeight: 26, marginBottom: 10 },
  stats: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  stat: { width: "47%", flexGrow: 1, borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.card, padding: 14, gap: 2 },
  num: { fontFamily: fonts.serif, fontSize: 28, lineHeight: 34 },
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.card, padding: 14, gap: 8, marginBottom: 10 },
  chipsRow: { flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" },
  tag: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  tagText: { fontFamily: fonts.sansSemiBold, fontSize: 11 },
  target: { borderRadius: 12, padding: 10, gap: 6 },
  owner: { flexDirection: "row", alignItems: "center", gap: 8 },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 2 },
  track: { height: 8, borderRadius: 4, overflow: "hidden" },
  webRow: { flexDirection: "row", alignItems: "center", gap: 12 },
});
