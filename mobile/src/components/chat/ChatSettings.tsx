/**
 * Chat settings, in one sheet: who sees when you were online, read receipts, and the send and
 * arrive sounds. Opened from the gear on Chats and from a chat's ⋯ menu; the same switches are
 * also in Settings.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { View } from "react-native";
import { Row } from "@/components/settings/Group";
import { Sheet } from "@/components/Sheet";
import { Switch } from "@/components/Switch";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { friendlyError } from "@/lib/errors";
import { setPref, usePrefs } from "@/lib/prefs";
import { useUserId } from "@/lib/session";
import { playSound } from "@/lib/sounds";
import { supabase } from "@/lib/supabase";

type Privacy = { hideLastSeen: boolean; readReceipts: boolean };

export function ChatSettings({ open, onClose }: { open: boolean; onClose: () => void }) {
  const me = useUserId();
  const qc = useQueryClient();
  const toast = useToast();
  const prefs = usePrefs();
  const privacy = useQuery({
    queryKey: ["privacy", me],
    enabled: !!me && open,
    queryFn: async (): Promise<Privacy> => {
      const { data } = await supabase.from("profiles").select("hide_last_seen, read_receipts").eq("id", me!).maybeSingle();
      return { hideLastSeen: !!data?.hide_last_seen, readReceipts: data?.read_receipts !== false };
    },
  });
  const setPrivacy = async (patch: { hide_last_seen?: boolean; read_receipts?: boolean }) => {
    qc.setQueryData(["privacy", me], (p: Privacy | undefined) =>
      p ? { hideLastSeen: patch.hide_last_seen ?? p.hideLastSeen, readReceipts: patch.read_receipts ?? p.readReceipts } : p
    );
    const { error } = await supabase.from("profiles").update(patch).eq("id", me!);
    if (error) {
      toast.show(friendlyError(error), "error");
      qc.invalidateQueries({ queryKey: ["privacy", me] });
    }
  };

  return (
    <Sheet open={open} onClose={onClose} height="fit">
      <View style={{ paddingHorizontal: 8, paddingBottom: 8 }}>
        <Text variant="sectionTitle" style={{ paddingHorizontal: 12, paddingBottom: 6 }}>
          Chat settings
        </Text>
        <Row
          icon="CheckCircle"
          label="Read receipts"
          second="Let people see when you've read their messages"
          trailing={<Switch label="Read receipts" value={!!privacy.data?.readReceipts} onChange={(v) => setPrivacy({ read_receipts: v })} />}
        />
        <Row
          icon="Clock"
          label="Show when you were last online"
          second="If you hide yours, you won't see other people's either"
          trailing={
            <Switch
              label="Show when you were last online"
              value={!privacy.data?.hideLastSeen}
              onChange={(v) => setPrivacy({ hide_last_seen: !v })}
            />
          }
        />
        <Row
          icon="Send"
          label="Send sound"
          second="A soft swoosh when a message goes"
          trailing={
            <Switch
              label="Send sound"
              value={prefs.keySounds}
              onChange={(v) => {
                setPref("keySounds", v);
                if (v) playSound("send");
              }}
            />
          }
        />
        <Row
          icon="Bell"
          label="Message sounds"
          second="A soft sound when a message arrives in an open chat"
          trailing={
            <Switch
              label="Message sounds"
              value={prefs.tapSounds}
              onChange={(v) => {
                setPref("tapSounds", v);
                if (v) setTimeout(() => playSound("receive"), 60);
              }}
            />
          }
        />
      </View>
    </Sheet>
  );
}
