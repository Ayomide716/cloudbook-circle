/**
 * Words with their hashtags as links: each #tag is drawn in the accent colour and opens its
 * page. Everything else is the Text it's given (style, colour, lines and all).
 */
import type { ComponentProps } from "react";
import { Text } from "@/components/Text";
import { openTag, splitTags } from "@/lib/hashtags";
import { useTheme } from "@/theme/ThemeProvider";

type Props = ComponentProps<typeof Text> & { children: string; tagColor?: string; onTag?: (tag: string) => void };

export function TaggedText({ children, tagColor, onTag, ...rest }: Props) {
  const { colors } = useTheme();
  const parts = splitTags(children);
  if (!parts.some((p) => p.kind === "tag")) return <Text {...rest}>{children}</Text>;
  return (
    <Text {...rest}>
      {parts.map((p, i) =>
        p.kind === "text" ? (
          p.text
        ) : (
          <Text
            key={i}
            color={tagColor ?? colors.primary}
            style={{ fontFamily: "Figtree-SemiBold" }}
            onPress={() => (onTag ? onTag(p.tag) : openTag(p.tag))}
            accessibilityRole="link"
          >
            #{p.tag}
          </Text>
        )
      )}
    </Text>
  );
}
