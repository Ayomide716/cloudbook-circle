import { router } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { Avatar } from "@/components/Avatar";
import { useConfirm } from "@/components/Confirm";
import { PressableScale } from "@/components/PressableScale";
import { Sheet } from "@/components/Sheet";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { Icon } from "@/icons/Icon";
import { MAX_ACCOUNTS, rememberCurrent, removeAccount, switchTo, useSavedAccounts, type SavedAccount } from "@/lib/accounts";
import { useUserId } from "@/lib/session";
import { useTheme } from "@/theme/ThemeProvider";
import { space } from "@/theme/tokens";

const label = (a: SavedAccount) => a.name || a.email || "This account";

/** Your accounts on this phone: tap one to move to it, add another, or take one off the phone. */
export function AccountSwitcher({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { colors } = useTheme();
  const toast = useToast();
  const confirm = useConfirm();
  const me = useUserId();
  const saved = useSavedAccounts();
  const [busy, setBusy] = useState<string | null>(null);
  // The account you're on now always shows, with its newest name and photo.
  useEffect(() => {
    if (open) rememberCurrent().catch(() => {});
  }, [open]);
  const accounts = [...saved].sort((a, b) => (a.id === me ? -1 : b.id === me ? 1 : b.savedAt - a.savedAt));

  const pick = async (a: SavedAccount) => {
    if (busy) return;
    if (a.id === me) return onClose();
    setBusy(a.id);
    try {
      const result = await switchTo(a);
      onClose();
      if (result === "sign-in-again") toast.show(`${label(a)} was signed out. Add it again to use it here.`, "error");
      else toast.show(`You're now using ${label(a)}`);
    } catch {
      toast.show("Couldn't switch accounts. Check your connection and try again.", "error");
    } finally {
      setBusy(null);
    }
  };

  const remove = async (a: SavedAccount) => {
    const yes = await confirm({
      title: `Remove ${label(a)} from this phone?`,
      body: "It stays on Ember. You can add it again any time with its email and password, or Google.",
      confirm: "Remove",
      danger: true,
    });
    if (!yes) return;
    await removeAccount(a.id);
    toast.show(`${label(a)} removed from this phone`);
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      height="fit"
      header={
        <Text variant="sectionTitle" style={styles.title}>
          Switch account
        </Text>
      }
    >
      <View style={styles.list}>
        {accounts.map((a) => {
          const current = a.id === me;
          return (
            <PressableScale key={a.id} scaleTo={0.985} onPress={() => pick(a)} style={styles.row} accessibilityRole="button">
              <Avatar uri={a.avatar} name={a.name} size={44} />
              <View style={{ flex: 1 }}>
                <Text variant="name" numberOfLines={1}>
                  {label(a)}
                </Text>
                {!!a.email && (
                  <Text variant="second" tone="muted" numberOfLines={1}>
                    {a.email}
                  </Text>
                )}
              </View>
              {busy === a.id ? (
                <ActivityIndicator color={colors.mutedForeground} />
              ) : current ? (
                <View style={[styles.tick, { backgroundColor: colors.primary }]}>
                  <Icon name="Check" size={14} color={colors.primaryForeground} />
                </View>
              ) : (
                <PressableScale hitSlop={10} onPress={() => remove(a)} accessibilityLabel={`Remove ${label(a)} from this phone`}>
                  <Icon name="X" size={18} color={colors.mutedForeground} />
                </PressableScale>
              )}
            </PressableScale>
          );
        })}
        {accounts.length < MAX_ACCOUNTS ? (
          <PressableScale
            scaleTo={0.985}
            style={styles.row}
            accessibilityRole="button"
            onPress={() => {
              onClose();
              router.push("/add-account");
            }}
          >
            <View style={[styles.add, { borderColor: colors.border }]}>
              <Icon name="Plus" size={20} color={colors.foreground} />
            </View>
            <Text variant="body">Add account</Text>
          </PressableScale>
        ) : (
          <Text variant="second" tone="muted" style={styles.note}>
            This phone holds up to {MAX_ACCOUNTS} accounts. Remove one to add another.
          </Text>
        )}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  title: { paddingHorizontal: space.page, paddingBottom: 6 },
  list: { paddingHorizontal: space.page, paddingBottom: 12 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10 },
  tick: { width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  add: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  note: { paddingVertical: 10 },
});
