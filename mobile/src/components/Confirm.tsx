import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { Button } from "@/components/Button";
import { Sheet } from "@/components/Sheet";
import { Text } from "@/components/Text";
import { haptic } from "@/lib/haptics";
import { space } from "@/theme/tokens";

type Ask = { title: string; body?: string; confirm: string; danger?: boolean; cancel?: string };
type ConfirmApi = (ask: Ask) => Promise<boolean>;

const ConfirmContext = createContext<ConfirmApi>(async () => false);

/**
 * "Are you sure?" in Ember's own look: a small sheet from the bottom with the question, a line
 * on what happens, and two buttons. Used instead of Android's plain dialog everywhere.
 */
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [ask, setAsk] = useState<Ask | null>(null);
  const [open, setOpen] = useState(false);
  const answer = useRef<((yes: boolean) => void) | null>(null);
  const confirm = useCallback<ConfirmApi>((a) => {
    answer.current?.(false);
    setAsk(a);
    setOpen(true);
    if (a.danger) haptic.warning();
    return new Promise<boolean>((resolve) => {
      answer.current = resolve;
    });
  }, []);
  const settle = (yes: boolean) => {
    setOpen(false);
    answer.current?.(yes);
    answer.current = null;
  };
  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <Sheet open={open} onClose={() => settle(false)} height="fit">
        {ask && (
          <View style={styles.body}>
            <Text variant="sectionTitle">{ask.title}</Text>
            {!!ask.body && (
              <Text variant="body" tone="muted">
                {ask.body}
              </Text>
            )}
            <View style={styles.buttons}>
              <Button label={ask.confirm} full variant={ask.danger ? "destructive" : "ink"} onPress={() => settle(true)} />
              <Button label={ask.cancel ?? "Cancel"} full variant="soft" onPress={() => settle(false)} />
            </View>
          </View>
        )}
      </Sheet>
    </ConfirmContext.Provider>
  );
}

export function useConfirm() {
  return useContext(ConfirmContext);
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: space.page, gap: 8, paddingTop: 4 },
  buttons: { gap: 6, marginTop: 14 },
});
