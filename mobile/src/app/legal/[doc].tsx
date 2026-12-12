/** Terms of Service and Privacy Policy, inside the app (the same words as the website's). */
import { useLocalSearchParams, router } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { StyleSheet, View } from "react-native";
import { PRIVACY, TERMS } from "@shared/legal";
import { Screen } from "@/components/Screen";
import { Text } from "@/components/Text";
import { Icon } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { fonts, radius } from "@/theme/tokens";

export default function Legal() {
  const { doc } = useLocalSearchParams<{ doc: string }>();
  const { colors } = useTheme();
  const d = doc === "privacy" ? PRIVACY : TERMS;
  const other = doc === "privacy" ? { doc: "terms", label: "Terms of Service" } : { doc: "privacy", label: "Privacy Policy" };
  return (
    <Screen title={d.title} back padded>
      <Text variant="second" tone="muted">
        Updated {d.updated}
      </Text>
      <View style={[styles.summary, { backgroundColor: colors.secondary }]}>
        <Text variant="name">The short version</Text>
        {d.summary.map((s) => (
          <View key={s} style={styles.point}>
            <Icon name="Check" size={16} color={colors.primary} />
            <Text variant="second" style={{ flex: 1 }}>
              {s}
            </Text>
          </View>
        ))}
      </View>
      {d.sections.map((s, i) => (
        <View key={s.id} style={styles.section}>
          <Text variant="name" style={{ fontSize: 17 }}>
            {i + 1}. {s.title}
          </Text>
          {s.paragraphs?.map((p) => (
            <Text key={p} variant="body" style={styles.para}>
              {p}
            </Text>
          ))}
          {s.list?.map((p) => (
            <View key={p} style={styles.point}>
              <Text variant="body" tone="muted">
                •
              </Text>
              <Text variant="body" style={{ flex: 1 }}>
                {p}
              </Text>
            </View>
          ))}
          {s.after?.map((p) => (
            <Text key={p} variant="body" style={styles.para}>
              {p}
            </Text>
          ))}
        </View>
      ))}
      <View style={[styles.contact, { borderColor: colors.border }]}>
        <Text variant="name">{d.contact.label}</Text>
        <Text variant="body" tone="primary" onPress={() => WebBrowser.openBrowserAsync(`mailto:${d.contact.email}`).catch(() => {})}>
          {d.contact.email}
        </Text>
      </View>
      <Text
        variant="body"
        tone="primary"
        style={{ fontFamily: fonts.sansSemiBold, paddingVertical: 18 }}
        onPress={() => router.replace({ pathname: "/legal/[doc]", params: { doc: other.doc } })}
      >
        Read the {other.label}
      </Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  summary: { padding: 16, borderRadius: radius.card, gap: 10, marginTop: 12 },
  section: { marginTop: 22, gap: 8 },
  para: { lineHeight: 23 },
  point: { flexDirection: "row", gap: 8, alignItems: "flex-start" },
  contact: { marginTop: 26, paddingTop: 16, borderTopWidth: StyleSheet.hairlineWidth, gap: 4 },
});
