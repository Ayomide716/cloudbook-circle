/**
 * Chat settings for all your chats, from the gear on Chats and the Chats row in Settings:
 * privacy, sounds and notifications, and media. A single chat's theme, wallpaper and mute are
 * in that chat's ⋯ menu.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ScrollView, View } from "react-native";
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

function Title({ children }: { children: string }) {
  return (
    <Text variant="second" tone="muted" style={{ paddingHorizontal: 12, paddingTop: 14, paddingBottom: 2, fontFamily: "Figtree-SemiBold", fontSize: 12, letterSpacing: 0.6 }}>
      {children}
    </Text>
  );
}

export function ChatSettings({ open, onClose }: { open: boolean; onClose: () => void }) {
  const me = useUserId();
  const qc = useQueryClient();
  const toast = useToast();
  const prefs = usePrefs();
  // Both are kept on the phone (see query.ts), so the sheet opens with them at once and checks
  // the server in the background; a switch changes at once and saves behind it.
  const privacy = useQuery({
    queryKey: ["privacy", me],
    // Read while the sheet is still closed, so it opens already filled in.
    enabled: !!me,
    staleTime: 10 * 60_000,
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
  // Message notifications: the same switch as on the web (notification_preferences.messages).
  const notify = useQuery({
    queryKey: ["notify-messages", me],
    // Read while the sheet is still closed, so it opens already filled in.
    enabled: !!me,
    staleTime: 10 * 60_000,
    queryFn: async () => {
      const { data } = await supabase.from("notification_preferences").select("messages").eq("user_id", me!).maybeSingle();
      return data?.messages !== false;
    },
  });
  const setNotify = async (on: boolean) => {
    qc.setQueryData(["notify-messages", me], on);
    const { error } = await supabase
      .from("notification_preferences")
      .upsert({ user_id: me!, messages: on, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
    if (error) {
      toast.show(friendlyError(error), "error");
      qc.invalidateQueries({ queryKey: ["notify-messages", me] });
    }
  };

  return (
    <Sheet open={open} onClose={onClose} height={0.78} expandTo={0.94}>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 8, paddingBottom: 24 }}>
        <Text variant="sectionTitle" style={{ paddingHorizontal: 12, paddingBottom: 2 }}>
          Chat settings
        </Text>

        <Title>PRIVACY</Title>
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
            <Switch label="Show when you were last online" value={!privacy.data?.hideLastSeen} onChange={(v) => setPrivacy({ hide_last_seen: !v })} />
          }
        />
        <Row
          icon="PenLine"
          label="Show when you're typing"
          second="Off: people won't see “typing…” from you"
          trailing={<Switch label="Show when you're typing" value={prefs.typingIndicator} onChange={(v) => setPref("typingIndicator", v)} />}
        />

        <Title>SOUNDS AND NOTIFICATIONS</Title>
        <Row
          icon="Bell"
          label="Message notifications"
          second="On your phone when a message arrives. You can mute one chat from its ⋯ menu."
          trailing={<Switch label="Message notifications" value={notify.data !== false} onChange={setNotify} />}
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
          icon="Volume2"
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

        <Title>MEDIA</Title>
        <Row
          icon="Sparkles"
          label="Send photos and videos in HD"
          second="Full quality. Uses more data. You can still switch it for each send."
          trailing={<Switch label="Send photos and videos in HD" value={prefs.chatHd} onChange={(v) => setPref("chatHd", v)} />}
        />
        <Row
          icon="Download"
          label="Photos on Wi-Fi only"
          second="On mobile data, photos people send wait for a tap before they download"
          trailing={<Switch label="Photos on Wi-Fi only" value={prefs.chatPhotosWifiOnly} onChange={(v) => setPref("chatPhotosWifiOnly", v)} />}
        />
        <Row
          icon="Video"
          label="Videos on Wi-Fi only"
          second="In chats and group chats, videos wait for a tap before they download on mobile data"
          trailing={<Switch label="Videos on Wi-Fi only" value={prefs.chatVideosWifiOnly} onChange={(v) => setPref("chatVideosWifiOnly", v)} />}
        />
      </ScrollView>
    </Sheet>
  );
}
