import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AdStats, AdThumb, StatusPill } from "@/components/ads/AdBits";
import { router } from "expo-router";
import { AdCard } from "@/components/ads/AdCard";
import { Button } from "@/components/Button";
import { Chips } from "@/components/Chips";
import { EmptyState } from "@/components/EmptyState";
import { Field } from "@/components/Field";
import { PressableScale } from "@/components/PressableScale";
import { Sheet } from "@/components/Sheet";
import { Switch } from "@/components/Switch";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { adminAdAction, naira, saveAdSettings, useAdminAds, useAdSettings, type AdminAd } from "@/lib/ads";
import { friendlyError } from "@/lib/errors";
import { useTheme } from "@/theme/ThemeProvider";
import { fonts, radius, space } from "@/theme/tokens";

/** Admin: ads waiting to be paid or checked, the ones running, and every ad. */
export function AdsReview({ openId }: { openId?: string }) {
  const { colors } = useTheme();
  const [filter, setFilter] = useState<"waiting" | "running" | "all">("waiting");
  const ads = useAdminAds(filter);
  const [open, setOpen] = useState<AdminAd | null>(null);
  // Opened from an alert about one ad: show that ad's review straight away.
  const every = useAdminAds("all", !!openId);
  const opened = useRef<string | null>(null);
  useEffect(() => {
    if (!openId || opened.current === openId) return;
    const hit = every.data?.find((a) => a.id === openId);
    if (hit) {
      opened.current = openId;
      setOpen(hit);
    }
  }, [openId, every.data]);
  const list = ads.data ?? [];
  return (
    <View style={{ gap: 8 }}>
      <View style={{ marginHorizontal: -space.page }}>
        <Chips
          value={filter}
          onChange={setFilter}
          options={[
            { value: "waiting", label: "Waiting" },
            { value: "running", label: "Running" },
            { value: "all", label: "All ads" },
          ]}
        />
      </View>
      {list.length === 0 ? (
        <EmptyState
          icon="Megaphone"
          title={filter === "waiting" ? "No ads waiting" : "No ads here"}
          body="New ads show here to be marked paid and approved."
        />
      ) : (
        list.map((a) => (
          <PressableScale key={a.id} scaleTo={0.985} onPress={() => setOpen(a)} style={[styles.row, { borderColor: colors.border }]}>
            <AdThumb ad={a} size={52} />
            <View style={{ flex: 1, gap: 3 }}>
              <Text variant="name" numberOfLines={1}>
                {a.headline}
              </Text>
              <Text variant="second" tone="muted" numberOfLines={1}>
                {a.owner_name ?? "Someone"} · {a.admin_free ? "Free" : naira(a.price)}
                {a.reports ? ` · ${a.reports} report${a.reports === 1 ? "" : "s"}` : ""}
              </Text>
              <StatusPill status={a.status} />
            </View>
          </PressableScale>
        ))
      )}
      <AdReviewSheet ad={open} onClose={() => setOpen(null)} />
    </View>
  );
}

function AdReviewSheet({ ad, onClose }: { ad: AdminAd | null; onClose: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { height: screenH } = useWindowDimensions();
  const [busy, setBusy] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  useEffect(() => {
    setRejecting(false);
    setReason("");
  }, [ad?.id]);
  if (!ad)
    return (
      <Sheet open={false} onClose={onClose}>
        {null}
      </Sheet>
    );
  const act = async (action: "mark_paid" | "approve" | "reject" | "pause" | "resume", done: string, why?: string) => {
    setBusy(action);
    try {
      await adminAdAction(ad.id, action, why);
      qc.invalidateQueries({ queryKey: ["admin-ads"] });
      toast.show(done);
      onClose();
    } catch (e) {
      toast.show(friendlyError(e), "error");
    } finally {
      setBusy(null);
    }
  };
  const aud = ad.audience ?? {};
  return (
    <Sheet open={!!ad} onClose={onClose} height={0.9}>
      <View style={{ flex: 1 }}>
        {/* The ad and its details scroll; the decision buttons stay at the bottom, always in reach. */}
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: space.page, gap: 10, paddingBottom: 16 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <StatusPill status={ad.status} />
            <Text variant="second" tone="muted">
              {ad.admin_free
                ? "Free (admin)"
                : `${naira(ad.price)}${ad.paid_at ? ` · paid by ${ad.payment_method === "card" ? "card" : "transfer"}` : " · not paid yet"}`}
            </Text>
          </View>
          <Text variant="second" tone="muted">
            Reference EMBER-AD-{ad.id.slice(0, 8).toUpperCase()} · by {ad.owner_name ?? "someone"}
          </Text>
          <View style={{ marginHorizontal: -space.page }}>
            <AdCard
              preview
              maxMediaHeight={Math.round(screenH * 0.32)}
              ad={{
                id: ad.id,
                owner_id: ad.owner_id,
                owner_name: ad.owner_name,
                owner_avatar: ad.owner_avatar,
                owner_verified: false,
                headline: ad.headline,
                body: ad.body,
                cta: ad.cta,
                link_url: ad.link_url,
                media: ad.media ?? [],
              }}
            />
          </View>
          <Text variant="second" tone="muted">
            Shows in {ad.placements.join(" and ")} · {aud.locations?.length ? aud.locations.join(", ") : "everywhere"} · ages{" "}
            {aud.age_min ?? "any"} to {aud.age_max ?? "any"}
            {aud.interests?.length ? ` · into ${aud.interests.join(", ")}` : ""}
          </Text>
          {!!ad.link_url && (
            <Text variant="second" tone="muted" selectable>
              Link: {ad.link_url}
            </Text>
          )}
          <Button
            label="See how it looks"
            icon="Eye"
            variant="soft"
            full
            onPress={() => router.push({ pathname: "/ads/preview", params: { id: ad.id } })}
          />
          <AdStats ad={ad} />
          {ad.reports > 0 && (
            <Text variant="body" color={colors.destructive}>
              Reported {ad.reports} time{ad.reports === 1 ? "" : "s"}.
            </Text>
          )}
        </ScrollView>
        <View
          style={[styles.footer, { borderColor: colors.border, paddingBottom: insets.bottom + 12, backgroundColor: colors.background }]}
        >
          {rejecting ? (
            <View style={{ gap: 8 }}>
              <Field label="Why it's not approved" placeholder="It's sent to them" value={reason} onChangeText={setReason} multiline />
              <Button
                label="Don't approve"
                variant="destructive"
                full
                loading={busy === "reject"}
                onPress={() => act("reject", "Ad not approved", reason)}
              />
              <Button label="Cancel" variant="soft" full onPress={() => setRejecting(false)} />
            </View>
          ) : (
            <View style={{ gap: 8 }}>
              {!ad.paid_at && !ad.admin_free && (
                <Button
                  label={`Mark paid (${naira(ad.price)})`}
                  full
                  loading={busy === "mark_paid"}
                  onPress={() => act("mark_paid", "Marked paid")}
                />
              )}
              {(ad.status === "in_review" || ad.status === "rejected" || (ad.status === "pending_payment" && ad.paid_at)) && (
                <Button
                  label="Approve and run"
                  icon="Check"
                  full
                  loading={busy === "approve"}
                  onPress={() => act("approve", "Ad approved and running")}
                />
              )}
              {ad.status === "active" && (
                <Button label="Pause" variant="soft" full loading={busy === "pause"} onPress={() => act("pause", "Ad paused")} />
              )}
              {ad.status === "paused" && (
                <Button
                  label="Run again"
                  variant="soft"
                  full
                  loading={busy === "resume"}
                  onPress={() => act("resume", "Ad running again")}
                />
              )}
              {ad.status !== "rejected" && ad.status !== "ended" && (
                <Button label="Don't approve" variant="soft" full onPress={() => setRejecting(true)} />
              )}
            </View>
          )}
        </View>
      </View>
    </Sheet>
  );
}

/** Admin: the bank details advertisers pay into, the daily price, and card payments on or off. */
export function AdSettingsSection() {
  const toast = useToast();
  const qc = useQueryClient();
  const { colors } = useTheme();
  const s = useAdSettings().data;
  const [bank, setBank] = useState("");
  const [name, setName] = useState("");
  const [number, setNumber] = useState("");
  const [price, setPrice] = useState("");
  const [pack3, setPack3] = useState("");
  const [pack7, setPack7] = useState("");
  const [boost, setBoost] = useState("");
  const [note, setNote] = useState("");
  const [cap, setCap] = useState("");
  const [proMonth, setProMonth] = useState("");
  const [proYear, setProYear] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!s) return;
    setBank(s.bank_name ?? "");
    setName(s.account_name ?? "");
    setNumber(s.account_number ?? "");
    setPrice(String(s.price_per_day));
    setPack3(s.pack_3_days != null ? String(s.pack_3_days) : "");
    setPack7(s.pack_7_days != null ? String(s.pack_7_days) : "");
    setBoost(s.boost_per_day != null ? String(s.boost_per_day) : "");
    setNote(s.transfer_note ?? "");
    setCap(s.ad_daily_cap != null ? String(s.ad_daily_cap) : "");
    setProMonth(s.pro_month_price != null ? String(s.pro_month_price) : "");
    setProYear(s.pro_year_price != null ? String(s.pro_year_price) : "");
  }, [s]);
  if (!s) {
    return (
      <Text variant="second" tone="muted">
        Run update 13's SQL file to set up ads.
      </Text>
    );
  }
  const save = async (extra?: { card_payments?: boolean }) => {
    const num = (v: string) => Number(v.replace(/[^0-9]/g, ""));
    const perDay = num(price);
    const packs = s.pack_3_days != null ? { pack_3_days: num(pack3), pack_7_days: num(pack7), boost_per_day: num(boost) } : {};
    if (!extra && [perDay, ...Object.values(packs)].some((n) => !n || n < 100))
      return toast.show("Each price needs to be at least ₦100", "error");
    // Update 31's settings, sent only once its SQL is in.
    const v31 = s.ad_daily_cap != null;
    const proPrice = (v: string) => (v.trim() ? num(v) : null);
    if (!extra && v31) {
      const c = num(cap);
      if (!c || c > 50) return toast.show("Times a day needs to be between 1 and 50", "error");
      if ([proPrice(proMonth), proPrice(proYear)].some((n) => n !== null && n < 100))
        return toast.show("Pro prices need to be at least ₦100, or left empty", "error");
    }
    const more = v31 ? { ad_daily_cap: num(cap), pro_month_price: proPrice(proMonth), pro_year_price: proPrice(proYear) } : {};
    setBusy(true);
    try {
      await saveAdSettings(
        extra ?? {
          ...more,
          bank_name: bank.trim() || null,
          account_name: name.trim() || null,
          account_number: number.replace(/\s/g, "") || null,
          price_per_day: perDay,
          ...packs,
          transfer_note: note.trim() || null,
        }
      );
      qc.invalidateQueries({ queryKey: ["ad-settings"] });
      toast.show("Ad settings saved");
    } catch (e) {
      toast.show(friendlyError(e), "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={[styles.box, { borderColor: colors.border }]}>
      <Field label="1 day (₦)" keyboardType="number-pad" value={price} onChangeText={setPrice} />
      {s.pack_3_days != null ? (
        <>
          <Field label="3 days (₦)" keyboardType="number-pad" value={pack3} onChangeText={setPack3} />
          <Field label="7 days (₦)" keyboardType="number-pad" value={pack7} onChangeText={setPack7} />
          <Field label="Boost a post, per day (₦)" keyboardType="number-pad" value={boost} onChangeText={setBoost} />
          <Text variant="second" tone="muted">
            Longer runs (14 and 30 days) cost what a day costs in the 7 day pack.
          </Text>
        </>
      ) : (
        <Text variant="second" tone="muted">
          Run update 14's SQL file for the 3 and 7 day packs and Boost a post.
        </Text>
      )}
      {s.ad_daily_cap != null ? (
        <>
          <Field label="Times one person sees the same ad a day" keyboardType="number-pad" value={cap} onChangeText={setCap} />
          <Field label="Ember Pro, a month (₦)" placeholder="Empty: not on sale yet" keyboardType="number-pad" value={proMonth} onChangeText={setProMonth} />
          <Field label="Ember Pro, a year (₦)" placeholder="Empty: not on sale yet" keyboardType="number-pad" value={proYear} onChangeText={setProYear} />
          <Text variant="second" tone="muted">
            Ember Pro removes ads. People pay by card through Flutterwave.
            {(() => {
              const m = Number(proMonth.replace(/[^0-9]/g, ""));
              const y = Number(proYear.replace(/[^0-9]/g, ""));
              if (!m || !y) return "";
              const save = m * 12 - y;
              return save > 0
                ? ` A year saves ${naira(save)} (${Math.round((save / (m * 12)) * 100)}% off 12 months).`
                : " The year costs as much as 12 months or more, so it shows no saving.";
            })()}
          </Text>
        </>
      ) : (
        <Text variant="second" tone="muted">
          Run update 31's SQL file for Ember Pro and the daily limit per person.
        </Text>
      )}
      <Field label="Bank" placeholder="Your bank's name" value={bank} onChangeText={setBank} />
      <Field label="Account name" value={name} onChangeText={setName} />
      <Field label="Account number" keyboardType="number-pad" value={number} onChangeText={setNumber} />
      <Field
        label="Note for advertisers (optional)"
        placeholder="e.g. Send proof of payment to ..."
        value={note}
        onChangeText={setNote}
        multiline
      />
      <Button label="Save" full loading={busy} onPress={() => save()} />
      <View style={styles.switchRow}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontFamily: fonts.sansSemiBold, fontSize: 15 }}>Card payments (Flutterwave)</Text>
          <Text variant="second" tone="muted">
            Turn on once the Flutterwave key and webhook are set up in Supabase.
          </Text>
        </View>
        <Switch label="Card payments" value={s.card_payments} onChange={(on) => save({ card_payments: on })} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  box: { borderWidth: 1, borderRadius: radius.card, padding: 14, gap: 12 },
  switchRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  footer: { paddingHorizontal: space.page, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth },
});
