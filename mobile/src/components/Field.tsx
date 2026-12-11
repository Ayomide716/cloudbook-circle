import { forwardRef, useState, type ComponentRef } from "react";
import { Pressable, StyleSheet, TextInput, View, type TextInputProps } from "react-native";
import { Icon, type IconName } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { fonts, radius } from "@/theme/tokens";
import { Text } from "./Text";

type Props = TextInputProps & { label: string; icon?: IconName; secret?: boolean };

/** A tall filled field with an icon and a label above it. Passwords get a show/hide eye. */
export const Field = forwardRef<ComponentRef<typeof TextInput>, Props>(function Field({ label, icon, secret, style, ...rest }, ref) {
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  const [shown, setShown] = useState(false);
  return (
    <View style={styles.wrap}>
      <Text variant="second" style={styles.label}>
        {label}
      </Text>
      <View
        style={[
          styles.box,
          rest.multiline && styles.boxTall,
          { backgroundColor: colors.secondary, borderColor: focused ? colors.foreground : "transparent" },
        ]}
      >
        {icon && <Icon name={icon} size={19} color={colors.mutedForeground} />}
        <TextInput
          ref={ref}
          placeholderTextColor={colors.mutedForeground}
          selectionColor={colors.primary}
          cursorColor={colors.primary}
          secureTextEntry={secret && !shown}
          accessibilityLabel={label}
          importantForAutofill="yes"
          {...rest}
          onFocus={(e) => {
            setFocused(true);
            rest.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            rest.onBlur?.(e);
          }}
          style={[styles.input, rest.multiline && styles.inputTall, { color: colors.foreground }, style]}
        />
        {secret && (
          <Pressable
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel={shown ? "Hide password" : "Show password"}
            onPress={() => setShown((s) => !s)}
          >
            <Icon name={shown ? "EyeOff" : "Eye"} size={19} color={colors.mutedForeground} />
          </Pressable>
        )}
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  wrap: { gap: 6 },
  label: { fontFamily: fonts.sansSemiBold, marginLeft: 2 },
  box: {
    height: 54,
    borderRadius: radius.field + 2,
    borderWidth: 1.5,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
  },
  input: { flex: 1, fontFamily: fonts.sans, fontSize: 16, height: "100%", paddingVertical: 0 },
  // A box that grows with its text: the caret starts inside it, at the top left.
  boxTall: { height: undefined, minHeight: 110, alignItems: "flex-start", paddingVertical: 12 },
  inputTall: { height: undefined, minHeight: 84, maxHeight: 220, textAlignVertical: "top", paddingTop: 0 },
});
