import { router } from "expo-router";
import { useEffect, useRef, useState, type ComponentRef } from "react";
import { StyleSheet, TextInput, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BackButton } from "@/components/BackButton";
import { EmptyState } from "@/components/EmptyState";
import { PersonRow } from "@/components/PersonRow";
import { Text } from "@/components/Text";
import { usePeopleSearch, useSuggestions } from "@/lib/people";
import { useUserId } from "@/lib/session";
import { useSystemBars } from "@/lib/system-bars";
import { Icon } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { ease, fonts, radius, space, stagger } from "@/theme/tokens";

/** Search people by name. Before you type, people you may know. */
export default function Search() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const me = useUserId();
  useSystemBars();
  const [term, setTerm] = useState("");
  const [debounced, setDebounced] = useState("");
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(term), 250);
    return () => clearTimeout(t);
  }, [term]);
  const results = usePeopleSearch(debounced);
  const suggestions = useSuggestions(me);
  const list = debounced.trim().length >= 2 ? (results.data ?? []).filter((p) => p.id !== me) : (suggestions.data ?? []).slice(0, 8);
  const open = (id: string) => router.push({ pathname: "/profile/[id]", params: { id } });

  return (
    <View style={[styles.flex, { backgroundColor: colors.background, paddingTop: insets.top + 8 }]}>
      <View style={styles.bar}>
        <BackButton />
        <View style={[styles.field, { backgroundColor: colors.secondary }]}>
          <Icon name="Search" size={17} color={colors.mutedForeground} />
          <TextInput
            ref={input}
            autoFocus
            value={term}
            onChangeText={setTerm}
            placeholder="Search Ember"
            placeholderTextColor={colors.mutedForeground}
            selectionColor={colors.primary}
            returnKeyType="search"
            style={[styles.input, { color: colors.foreground }]}
          />
        </View>
      </View>
      <Animated.ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: space.page, paddingBottom: insets.bottom + 40 }}
      >
        {debounced.trim().length < 2 && list.length > 0 && (
          <Text variant="sectionTitle" style={{ marginBottom: 6 }}>
            People you may know
          </Text>
        )}
        {debounced.trim().length >= 2 && !results.isLoading && list.length === 0 ? (
          <EmptyState icon="Search" title="No one by that name" body="Check the spelling, or try their first name only." />
        ) : (
          list.map((p, i) => (
            <Animated.View key={p.id} entering={FadeInDown.delay(stagger(i)).duration(300).easing(ease.out)}>
              <PersonRow name={p.full_name ?? "Ember user"} avatar={p.avatar_url} onPress={() => open(p.id)} />
            </Animated.View>
          ))
        )}
      </Animated.ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  bar: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: space.page },
  field: { flex: 1, height: 42, borderRadius: radius.round, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14 },
  input: { flex: 1, fontFamily: fonts.sans, fontSize: 16, paddingVertical: 0 },
});
