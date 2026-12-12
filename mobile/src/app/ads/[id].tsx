import { useQueryClient } from "@tanstack/react-query";
import * as Clipboard from "expo-clipboard";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { AppState, StyleSheet, View } from "react-native";
import { AdStats, StatusPill } from "@/components/ads/AdBits";
import { AdCard } from "@/components/ads/AdCard";
import { Button } from "@/components/Button";
import { useConfirm } from "@/components/Confirm";
import { EmptyState } from "@/components/EmptyState";
import { PressableScale } from "@/components/PressableScale";
import { Screen } from "@/components/Screen";
import { Skeleton } from "@/components/Skeleton";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { checkCardPayment, deleteAd, naira, payByCard, updateAd, useAd, useAdSettings, type ShownAd } from "@/lib/ads";
import { friendlyError } from "@/lib/errors";
import { emailSupport, SUPPORT_EMAIL } from "@/lib/links";
import { useMyProfile } from "@/lib/session";
import { Icon } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { fonts, radius, space } from "@/theme/tokens";

/** One of your ads: how it looks, how it's doing, and paying for it, pausing or changing it. */
export default function AdPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const ad = useAd(id);
  const settings = useAdSettings().data;
  const me = useMyProfile().data;
  const { colors } = useTheme();
  const toast = useToast();
  const confirm = useConfirm();
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const a = ad.data;

  // Opening an unpaid ad that a card payment was started for: ask once whether it went through.
  const checkedOnOpen = useRef(false);
  useEffect(() => {
    const cur = ad.data;
    if (checkedOnOpen.current || !cur || cur.paid_at || cur.admin_free || !settings?.card_payments) return;
    checkedOnOpen.current = true;
    checkCardPayment(cur.id)
      .then((paid) => {
        if (paid) {
          toast.show("Payment received. Your ad is now in review.");
          ad.refetch();
        }
      })
      .catch(() => {});
  }, [ad, settings?.card_payments, toast]);

  // Back from the card payment page: look again (the payment is confirmed by the server).
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => {
      if (s !== "active") return;
      const cur = ad.data;
      // Paid by card just now? Check with Flutterwave through Ember's server, then look again.
      if (cur && !cur.paid_at && !cur.admin_free && settings?.card_payments) {
        checkCardPayment(cur.id)
          .then((paid) => {
            if (paid) toast.show("Payment received. Your ad is now in review.");
          })
          .finally(() => ad.refetch());
      } else ad.refetch();
    });
    return () => sub.remove();
  }, [ad, settings?.card_payments, toast]);

  if (ad.isLoading) {
    return (
      <Screen title="Your ad" back padded>
        <Skeleton w="100%" h={320} r={16} />
      </Screen>
    );
  }
  if (!a) {
    return (
      <Screen title="Your ad" back padded>
        <EmptyState icon="Megaphone" title="Ad not found" body="It may have been deleted." />
      </Screen>
    );
  }

  const shown: ShownAd = {
    id: a.id,
    owner_id: a.owner_id,
    owner_name: me?.full_name ?? null,
    owner_avatar: me?.avatar_url ?? null,
    owner_verified: !!me?.is_verified,
    headline: a.headline,
    body: a.body,
    cta: a.cta,
    link_url: a.link_url,
    media: a.media,
    boost_post_id: a.boost_post_id ?? null,
    boost_reel_id: a.boost_reel_id ?? null,
  };
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["ad", a.id] });
    qc.invalidateQueries({ queryKey: ["my-ads"] });
  };
  const run = async (label: string, fn: () => Promise<void>, done?: string) => {
    setBusy(label);
    try {
      await fn();
      refresh();
      if (done) toast.show(done);
    } catch (e) {
      toast.show(friendlyError(e), "error");
    } finally {
      setBusy(null);
    }
  };
  const copy = async (text: string, what: string) => {
    await Clipboard.setStringAsync(text);
    toast.show(`${what} copied`);
  };
  const reference = `EMBER-AD-${a.id.slice(0, 8).toUpperCase()}`;
  const unpaid = a.status === "pending_payment" && !a.paid_at && !a.admin_free;
  const dates = `${new Date(a.starts_at).toLocaleDateString(undefined, { day: "numeric", month: "short" })} to ${
    a.ends_at ? new Date(a.ends_at).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : "no end date"
  }`;

  return (
    <Screen title="Your ad" back padded>
      <View style={{ gap: 6, marginBottom: 12 }}>
        <StatusPill status={a.status} />
        <Text variant="second" tone="muted">
          {dates} · {a.admin_free ? "Free (admin)" : naira(a.price)}
        </Text>
        {a.status === "rejected" && !!a.reject_reason && (
          <View style={[styles.note, { backgroundColor: colors.secondary }]}>
            <Text variant="body">Ember's team didn't approve it: {a.reject_reason}</Text>
            <Text variant="second" tone="muted">
              Change the ad and it goes back for review{a.paid_at ? "" : " once it's paid"}.
            </Text>
          </View>
        )}
        {a.status === "in_review" && (
          <Text variant="body" tone="muted">
            Paid, thank you. Ember's team is checking it now, and it starts showing once it's approved.
          </Text>
        )}
        {(a.status === "pending_payment" || a.status === "in_review") && !a.admin_free && (
          <Text
            variant="second"
            tone="muted"
            onPress={() => emailSupport(`Ad payment ${reference}`, `My ad ${reference} ...`)}
            accessibilityRole="link"
          >
            Paid but your ad isn't showing, or charged twice? Email {SUPPORT_EMAIL} with {reference}.
          </Text>
        )}
      </View>

      {unpaid && (
        <View style={[styles.pay, { borderColor: colors.border }]}>
          <Text variant="sectionTitle">Pay {naira(a.price)} to send it for review</Text>
          {settings?.card_payments && (
            <Button
              label="Pay with card"
              icon="Lock"
              full
              loading={busy === "card"}
              onPress={() =>
                run("card", async () => {
                  if (await payByCard(a.id)) toast.show("Payment received. Your ad is now in review.");
                })
              }
            />
          )}
          {settings?.account_number ? (
            <View style={{ gap: 8 }}>
              <Text variant="body" tone="muted">
                {settings.card_payments ? "Or pay by bank transfer:" : "Pay by bank transfer:"}
              </Text>
              <CopyRow label="Bank" value={settings.bank_name ?? ""} />
              <CopyRow label="Account name" value={settings.account_name ?? ""} />
              <CopyRow
                label="Account number"
                value={settings.account_number}
                onCopy={() => copy(settings.account_number!, "Account number")}
              />
              <CopyRow label="Amount" value={naira(a.price)} onCopy={() => copy(String(a.price), "Amount")} />
              <CopyRow label="Reference" value={reference} onCopy={() => copy(reference, "Reference")} />
              <Text variant="second" tone="muted">
                {settings.transfer_note ||
                  "Use the reference so we can match your payment. Once Ember's team sees it, your ad is marked paid and checked."}
              </Text>
            </View>
          ) : (
            !settings?.card_payments && (
              <Text variant="body" tone="muted">
                Payment details will show here soon. Ember's team is setting them up.
              </Text>
            )
          )}
        </View>
      )}

      <Text variant="sectionTitle" style={{ marginTop: 18, marginBottom: 8 }}>
        How it's doing
      </Text>
      <AdStats ad={a} />

      <Text variant="sectionTitle" style={{ marginTop: 18, marginBottom: 4 }}>
        Your ad
      </Text>
      <View style={{ marginHorizontal: -space.page }}>
        <AdCard ad={shown} preview />
      </View>
      <View style={{ marginTop: 12 }}>
        <Button
          label="See how it looks"
          icon="Eye"
          variant="soft"
          full
          onPress={() => router.push({ pathname: "/ads/preview", params: { id: a.id } })}
        />
      </View>

      <View style={{ gap: 8, marginTop: 16 }}>
        {a.status === "active" && (
          <Button
            label="Pause ad"
            icon="Pause"
            variant="soft"
            full
            loading={busy === "pause"}
            onPress={() => run("pause", () => updateAd(a.id, { status: "paused" }), "Ad paused")}
          />
        )}
        {a.status === "paused" && (
          <Button
            label="Start again"
            icon="Play"
            full
            loading={busy === "resume"}
            onPress={() => run("resume", () => updateAd(a.id, { status: "active" }), "Ad running again")}
          />
        )}
        {a.status !== "ended" && (
          <Button
            label="Change ad"
            icon="Pencil"
            variant="soft"
            full
            onPress={() => router.push({ pathname: "/ads/new", params: { id: a.id } })}
          />
        )}
        {(!a.paid_at || a.admin_free) && (
          <Button
            label="Delete ad"
            icon="Trash2"
            variant="soft"
            full
            loading={busy === "delete"}
            onPress={async () => {
              const yes = await confirm({ title: "Delete this ad?", body: "It's removed for good.", confirm: "Delete", danger: true });
              if (!yes) return;
              await run("delete", () => deleteAd(a.id), "Ad deleted");
              router.back();
            }}
          />
        )}
      </View>
    </Screen>
  );
}

function CopyRow({ label, value, onCopy }: { label: string; value: string; onCopy?: () => void }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.copyRow, { backgroundColor: colors.secondary }]}>
      <View style={{ flex: 1 }}>
        <Text variant="second" tone="muted">
          {label}
        </Text>
        <Text style={{ fontFamily: fonts.sansSemiBold, fontSize: 16 }} selectable>
          {value}
        </Text>
      </View>
      {onCopy && (
        <PressableScale hitSlop={8} onPress={onCopy} accessibilityLabel={`Copy ${label}`}>
          <Icon name="Copy" size={18} color={colors.foreground} />
        </PressableScale>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  note: { borderRadius: radius.field, padding: 12, gap: 4, marginTop: 6 },
  pay: { borderWidth: 1, borderRadius: radius.card, padding: 14, gap: 12 },
  copyRow: { flexDirection: "row", alignItems: "center", gap: 10, borderRadius: radius.field, paddingHorizontal: 12, paddingVertical: 8 },
});
