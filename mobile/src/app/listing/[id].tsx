import { Image } from "expo-image";
import { useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { shortTime } from "@shared/time";
import { Button } from "@/components/Button";
import { useConfirm } from "@/components/Confirm";
import { useToast } from "@/components/Toast";
import { adminRemove, useStaff } from "@/lib/admin";
import { friendlyError } from "@/lib/errors";
import { supabase } from "@/lib/supabase";
import { EmptyState } from "@/components/EmptyState";
import { PersonRow } from "@/components/PersonRow";
import { Screen } from "@/components/Screen";
import { Text } from "@/components/Text";
import { formatPrice, useListings } from "@/lib/places";
import { useUserId } from "@/lib/session";
import { useTheme } from "@/theme/ThemeProvider";
import { fonts, radius, space } from "@/theme/tokens";

/** One listing: its photos, the price, the details, the seller and Message seller. */
export default function ListingPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const me = useUserId();
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const l = useListings().data?.find((x) => x.id === id);
  const confirm = useConfirm();
  const isAdmin = useStaff().staff;
  const toast = useToast();
  const qc = useQueryClient();
  const [deleting, setDeleting] = useState(false);
  const remove = async () => {
    const asAdmin = !!l && l.user_id !== me;
    const yes = await confirm({
      title: asAdmin ? "Remove this listing?" : "Delete this listing?",
      body: asAdmin ? "It's removed from Marketplace for everyone, its seller included." : "It's removed from Marketplace for everyone.",
      confirm: asAdmin ? "Remove" : "Delete",
      danger: true,
    });
    if (!yes || !l) return;
    setDeleting(true);
    let error: unknown = null;
    if (asAdmin) await adminRemove("marketplace_listings", l.id).catch((e) => (error = e));
    else error = (await supabase.from("marketplace_listings").delete().eq("id", l.id).eq("user_id", me!)).error;
    setDeleting(false);
    if (error) return toast.show(friendlyError(error), "error");
    await qc.invalidateQueries({ queryKey: ["listings"] });
    toast.show(asAdmin ? "Listing removed" : "Listing deleted");
    router.back();
  };
  if (!l)
    return (
      <Screen title="Listing" back padded>
        {<EmptyState icon="ShoppingBag" title="This listing is gone" body="It may have sold or been taken down." />}
      </Screen>
    );
  const w = width - space.page * 2;
  return (
    <Screen title="Listing" back padded>
      {(l.image_urls ?? []).length > 0 && (
        <ScrollView
          horizontal
          snapToInterval={w + 8}
          decelerationRate="fast"
          showsHorizontalScrollIndicator={false}
          style={{ marginHorizontal: -space.page }}
          contentContainerStyle={{ paddingHorizontal: space.page, gap: 8 }}
        >
          {l.image_urls!.map((u) => (
            <Image
              key={u}
              source={{ uri: u }}
              style={{ width: w, height: w, borderRadius: radius.card, backgroundColor: colors.secondary }}
              contentFit="cover"
            />
          ))}
        </ScrollView>
      )}
      <Text style={[styles.price, { color: colors.primary }]}>{formatPrice(Number(l.price))}</Text>
      <Text variant="sectionTitle">{l.title}</Text>
      <Text variant="second" tone="muted" style={{ marginTop: 4 }}>
        {[l.condition, l.category, l.location, `listed ${shortTime(l.created_at)}`].filter(Boolean).join(" · ")}
      </Text>
      {!!l.description && (
        <Text variant="body" style={{ marginTop: 12 }}>
          {l.description}
        </Text>
      )}
      <View style={[styles.seller, { borderColor: colors.border }]}>
        <PersonRow
          name={l.profiles?.full_name ?? "Seller"}
          second="Seller"
          avatar={l.profiles?.avatar_url}
          onPress={() => router.push({ pathname: "/profile/[id]", params: { id: l.user_id } })}
        />
      </View>
      {(l.user_id === me || isAdmin) && (
        <Button
          label={l.user_id === me ? "Delete listing" : "Remove as admin"}
          icon={l.user_id === me ? "Trash2" : "Shield"}
          variant="soft"
          full
          loading={deleting}
          onPress={remove}
        />
      )}
      {l.user_id !== me && (
        <Button
          label="Message seller"
          icon="MessageCircle"
          full
          onPress={() => router.push({ pathname: "/chat/[id]", params: { id: l.user_id } })}
        />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  price: { fontFamily: fonts.serif, fontSize: 28, lineHeight: 34, marginTop: 16 },
  seller: { borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, marginVertical: 16, paddingVertical: 4 },
});
