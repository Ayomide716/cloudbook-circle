import { router, useLocalSearchParams } from "expo-router";
import { useEffect } from "react";
import { View } from "react-native";
import { useTheme } from "@/theme/ThemeProvider";

/**
 * Where Flutterwave's payment page hands back to Ember (ember://pay-return?ad=…). The payment
 * window has already closed; this steps straight back to the ad, which checks the payment.
 */
export default function PayReturn() {
  const { ad } = useLocalSearchParams<{ ad?: string }>();
  const { colors } = useTheme();
  useEffect(() => {
    const t = setTimeout(() => {
      if (router.canGoBack()) router.back();
      else if (ad && /^[0-9a-f-]{36}$/i.test(ad)) router.replace({ pathname: "/ads/[id]", params: { id: ad } });
      else router.replace("/ads");
    }, 0);
    return () => clearTimeout(t);
  }, [ad]);
  return <View style={{ flex: 1, backgroundColor: colors.background }} />;
}
