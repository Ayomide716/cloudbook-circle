import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { Avatar } from "@/components/Avatar";
import { Button } from "@/components/Button";
import { Chips } from "@/components/Chips";
import { EmptyState } from "@/components/EmptyState";
import { IconButton } from "@/components/IconButton";
import { PersonRow } from "@/components/PersonRow";
import { Screen } from "@/components/Screen";
import { PostSkeleton } from "@/components/Skeleton";
import { Switch } from "@/components/Switch";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { haptic } from "@/lib/haptics";
import { playSound, type SoundName } from "@/lib/sounds";
import { space } from "@/theme/tokens";

/** Every shared part on one page, for review. Only in development builds. */
export default function Parts() {
  const toast = useToast();
  const [chip, setChip] = useState("all");
  const [on, setOn] = useState(true);
  return (
    <Screen title="Shared parts" back>
      <Section title="Type">
        <Text variant="pageTitle">Page title</Text>
        <Text variant="sectionTitle">Section title</Text>
        <Text variant="quote">A quote post, set in the serif.</Text>
        <Text variant="body">Body text in Figtree, 15 on 22, for everything you read.</Text>
        <Text variant="second" tone="muted">
          A second line, for times and details
        </Text>
      </Section>

      <Section title="Buttons">
        <View style={styles.wrap}>
          <Button label="Post" />
          <Button label="Cancel" variant="outline" />
          <Button label="Follow" variant="clay" />
          <Button label="Message" variant="soft" icon="MessageCircle" />
        </View>
        <Button label="Log in" size="lg" full />
        <View style={styles.wrap}>
          <IconButton icon="Search" label="Search" />
          <IconButton icon="Bell" label="Notifications" badge={3} />
          <IconButton icon="ChevronLeft" label="Back" variant="outline" size={36} />
          <Switch label="Example" value={on} onChange={setOn} />
        </View>
      </Section>

      <Section title="Chips" flush>
        <Chips
          value={chip}
          onChange={setChip}
          options={[
            { value: "all", label: "All" },
            { value: "requests", label: "Requests" },
            { value: "suggestions", label: "Suggestions" },
            { value: "yours", label: "Your friends" },
          ]}
        />
      </Section>

      <Section title="People" flush>
        <PersonRow name="Tolu Adebayo" second="12 mutual friends" online trailing={<Button label="Confirm" />} />
        <PersonRow name="Chidi Okafor" second="Active 5m ago" trailing={<Button label="Message" variant="soft" />} />
        <View style={[styles.wrap, { paddingHorizontal: space.page, paddingTop: 12 }]}>
          <Avatar name="Amara" size={56} online />
          <Avatar name="Bola" size={44} ring="ink" />
          <Avatar name="Kemi" size={32} />
        </View>
      </Section>

      <Section title="Toasts, haptics and sounds">
        <View style={styles.wrap}>
          <Button label="Toast" variant="soft" onPress={() => toast.show("Saved to your collection")} />
          <Button label="Success" variant="soft" onPress={() => toast.show("Posted", "success")} />
          <Button label="Error" variant="soft" onPress={() => toast.show("Couldn't send. Check your connection.", "error")} />
        </View>
        <View style={styles.wrap}>
          {(["like", "send", "receive", "posted", "pop"] as SoundName[]).map((s) => (
            <Button key={s} label={s} variant="outline" onPress={() => playSound(s)} />
          ))}
        </View>
        <View style={styles.wrap}>
          <Button label="Tick" variant="outline" onPress={haptic.tick} />
          <Button label="Light" variant="outline" onPress={haptic.light} />
          <Button label="Medium" variant="outline" onPress={haptic.medium} />
          <Button label="Success" variant="outline" onPress={haptic.success} />
        </View>
      </Section>

      <Section title="Loading" flush>
        <PostSkeleton />
      </Section>

      <Section title="Empty" flush>
        <EmptyState
          icon="Users"
          title="Your feed is quiet"
          body="Add a few friends and their posts will show up here."
          action={{ label: "Find friends", onPress: () => {} }}
        />
      </Section>
    </Screen>
  );
}

function Section({ title, children, flush }: { title: string; children: React.ReactNode; flush?: boolean }) {
  return (
    <View style={styles.section}>
      <Text variant="sectionTitle" style={styles.sectionTitle}>
        {title}
      </Text>
      <View style={[styles.body, !flush && { paddingHorizontal: space.page }]}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { marginTop: space.xl },
  sectionTitle: { paddingHorizontal: space.page, marginBottom: 10 },
  body: { gap: 12 },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 10, alignItems: "center" },
});
