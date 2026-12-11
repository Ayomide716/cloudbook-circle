import { EmptyState } from "./EmptyState";

/** When a page can't load: what happened, and one way to try again. */
export function LoadError({ onRetry }: { onRetry: () => void }) {
  return (
    <EmptyState
      icon="WifiOff"
      title="Couldn't load this"
      body="Check your connection and try again."
      action={{ label: "Try again", onPress: onRetry }}
    />
  );
}
