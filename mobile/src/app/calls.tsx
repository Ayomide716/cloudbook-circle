import { router } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { Chips } from "@/components/Chips";
import { EmptyState } from "@/components/EmptyState";
import { IconButton } from "@/components/IconButton";
import { LoadError } from "@/components/LoadError";
import { PersonRow } from "@/components/PersonRow";
import { Screen } from "@/components/Screen";
import { useCalls } from "@/lib/calls/CallProvider";
import { describeCall, useCallLogs } from "@/lib/calls/history";
import { useUserId } from "@/lib/session";
import { shortTime } from "@shared/time";
import { space } from "@/theme/tokens";
import { useTheme } from "@/theme/ThemeProvider";

/**
 * Your calls, newest first: who, voice or video, answered (with how long), missed or declined.
 * Tap a call to open the chat; the phone or camera button calls them back.
 */
export default function Calls() {
  const me = useUserId();
  const { colors } = useTheme();
  const logs = useCallLogs(me);
  const { startCall } = useCalls();
  const [filter, setFilter] = useState<"all" | "missed">("all");
  const list = (logs.data ?? []).filter((c) => filter === "all" || (c.callee_id === me && c.status === "missed"));

  return (
    <Screen title="Calls" back>
      <View style={{ paddingHorizontal: space.page, paddingBottom: 8 }}>
        <Chips
          flush
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: "All" },
            { value: "missed", label: "Missed" },
          ]}
        />
      </View>
      {logs.isError && !logs.data ? (
        <LoadError onRetry={() => logs.refetch()} />
      ) : !logs.isLoading && list.length === 0 ? (
        <EmptyState
          icon="Phone"
          title={filter === "missed" ? "No missed calls" : "No calls yet"}
          body="Voice and video calls with your friends show up here."
        />
      ) : (
        list.map((c) => {
          const { text, missed } = describeCall(c, me!);
          const who = c.other;
          const name = who?.full_name ?? "Ember user";
          return (
            <PersonRow
              key={c.id}
              name={name}
              avatar={who?.avatar_url}
              second={`${text} · ${shortTime(c.started_at)}`}
              onPress={() => who && router.push({ pathname: "/chat/[id]", params: { id: who.id } })}
              trailing={
                who ? (
                  <IconButton
                    icon={c.video ? "Video" : "Phone"}
                    label={`Call ${name} back`}
                    variant="plain"
                    color={missed ? colors.destructive : undefined}
                    onPress={() => startCall({ id: who.id, name, avatar: who.avatar_url }, !c.video)}
                  />
                ) : undefined
              }
            />
          );
        })
      )}
    </Screen>
  );
}
