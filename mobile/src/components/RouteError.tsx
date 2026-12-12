import * as Sentry from "@sentry/react-native";
import type { ErrorBoundaryProps } from "expo-router";
import { useEffect } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { EmptyState } from "@/components/EmptyState";
import { BackButton } from "@/components/BackButton";
import { useTheme } from "@/theme/ThemeProvider";

/**
 * A screen that hit an error: it's sent to Sentry, and the screen says so with Try again and a
 * way back, instead of going blank.
 */
export function RouteError({ error, retry }: ErrorBoundaryProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);
  return (
    <View style={{ flex: 1, backgroundColor: colors.background, paddingTop: insets.top + 70 }}>
      <EmptyState
        icon="AlertCircle"
        title="This screen ran into a problem"
        body="We've been sent the details. Try again, or go back."
        action={{ label: "Try again", onPress: retry }}
      />
      <View style={{ position: "absolute", top: insets.top + 10, left: 16 }}>
        <BackButton />
      </View>
    </View>
  );
}
