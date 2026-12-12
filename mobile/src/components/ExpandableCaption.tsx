/**
 * A caption over a photo or story: two lines, then "See more" if there's more. A tap shows it
 * all (scrolling if it's long) and another tap folds it back.
 */
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from "react-native";
import { Text } from "@/components/Text";
import { TaggedText } from "@/components/TaggedText";
import { fonts } from "@/theme/tokens";

export function ExpandableCaption({
  text,
  name,
  lines = 2,
  onToggle,
}: {
  text: string;
  /** The person's name above the words, as in the post photo viewer. */
  name?: string;
  lines?: number;
  /** Opening the full caption pauses a story; folding it plays on. */
  onToggle?: (open: boolean) => void;
}) {
  const { height } = useWindowDimensions();
  const [open, setOpen] = useState(false);
  const [more, setMore] = useState(false);
  const toggle = () => {
    if (!more && !open) return;
    setOpen(!open);
    onToggle?.(!open);
  };
  return (
    <Pressable onPress={toggle} accessibilityRole={more ? "button" : undefined} accessibilityHint={more ? (open ? "Shows less" : "Shows the whole caption") : undefined}>
      {!!name && (
        <Text style={styles.name} color="#fff" numberOfLines={1}>
          {name}
        </Text>
      )}
      {/* The whole caption, unseen, to count its lines. */}
      <View style={styles.measure} pointerEvents="none">
        <Text style={styles.text} onTextLayout={(e) => setMore(e.nativeEvent.lines.length > lines)}>
          {text}
        </Text>
      </View>
      {open ? (
        <ScrollView style={{ maxHeight: height * 0.4 }} nestedScrollEnabled>
          <Pressable onPress={toggle}>
            <TaggedText style={styles.text} color="#fff" tagColor="#fff">
              {text}
            </TaggedText>
          </Pressable>
        </ScrollView>
      ) : (
        <TaggedText style={styles.text} color="#fff" tagColor="#fff" numberOfLines={lines}>
          {text}
        </TaggedText>
      )}
      {more && (
        <Text style={styles.more} color="rgba(255,255,255,0.75)">
          {open ? "See less" : "See more"}
        </Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  name: { fontFamily: fonts.sansSemiBold, fontSize: 16, marginBottom: 2 },
  text: { fontFamily: fonts.sans, fontSize: 15, lineHeight: 21 },
  more: { fontFamily: fonts.sansSemiBold, fontSize: 14, marginTop: 2 },
  measure: { position: "absolute", left: 0, right: 0, opacity: 0 },
});
