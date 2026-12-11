import { router } from "expo-router";
import { IconButton } from "./IconButton";

/** A small outlined circle with a chevron, top left of every pushed screen. */
export function BackButton({ onPress, glass }: { onPress?: () => void; glass?: boolean }) {
  return (
    <IconButton
      icon="ChevronLeft"
      label="Back"
      variant={glass ? "glass" : "outline"}
      size={36}
      onPress={onPress ?? (() => (router.canGoBack() ? router.back() : router.replace("/")))}
    />
  );
}
