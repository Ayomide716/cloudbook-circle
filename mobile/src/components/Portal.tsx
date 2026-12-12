/**
 * Draws something above every screen while staying in Ember's own window (unlike a Modal, which
 * is a separate window on Android). The keyboard is only reported in Ember's window, so a sheet
 * with a text box drawn here can keep its box on top of the keyboard.
 */
import { useEffect, useId, useSyncExternalStore, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";

const nodes = new Map<string, ReactNode>();
let snapshot: [string, ReactNode][] = [];
const listeners = new Set<() => void>();
const emit = () => {
  snapshot = [...nodes.entries()];
  listeners.forEach((l) => l());
};

export function Portal({ children }: { children: ReactNode }) {
  const id = useId();
  useEffect(() => {
    nodes.set(id, children);
    emit();
  });
  useEffect(
    () => () => {
      nodes.delete(id);
      emit();
    },
    [id]
  );
  return null;
}

/** Once, at the top of the app, after the screens. */
export function PortalHost() {
  const list = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => snapshot
  );
  if (!list.length) return null;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      {list.map(([id, node]) => (
        <View key={id} style={StyleSheet.absoluteFill} pointerEvents="box-none">
          {node}
        </View>
      ))}
    </View>
  );
}
