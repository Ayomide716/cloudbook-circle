import { useQueryClient, type InfiniteData } from "@tanstack/react-query";
import * as Clipboard from "expo-clipboard";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { ScrollView, StyleSheet, TextInput, View } from "react-native";
import { Button } from "@/components/Button";
import { useConfirm } from "@/components/Confirm";
import { useSaveOffline } from "@/components/useSaveOffline";
import { PressableScale } from "@/components/PressableScale";
import { Sheet } from "@/components/Sheet";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { adminRemove, useStaff } from "@/lib/admin";
import { friendlyError } from "@/lib/errors";
import { hidePost } from "@/lib/hidden";
import { WEB_URL } from "@/lib/links";
import type { FeedPage, Post } from "@/lib/feed";
import { setPostAudience, setSnoozed, useUpdatePost } from "@/lib/feed";
import { supabase } from "@/lib/supabase";
import { Icon, type IconName } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { fonts, radius, space } from "@/theme/tokens";

const REASONS = [
  "Spam or misleading",
  "Harassment or bullying",
  "Hate speech",
  "Violence or dangerous content",
  "Nudity or sexual content",
  "False information",
  "Other",
];

/** Takes a post out of every list on this phone at once (after deleting or blocking). */
export function useDropPost() {
  const qc = useQueryClient();
  return (id: string) => {
    qc.setQueriesData<InfiniteData<FeedPage>>({ queryKey: ["feed"] }, (data) =>
      data ? { ...data, pages: data.pages.map((pg) => ({ ...pg, posts: pg.posts.filter((p) => p.id !== id) })) } : data
    );
    qc.setQueriesData<Post[]>({ queryKey: ["post-list"] }, (list) => list?.filter((p) => p.id !== id));
  };
}

/**
 * The ⋯ on a post, as on the web: Save, Copy text and Copy link for everyone; Edit and Delete on
 * your own; Hide, Report and Block on other people's.
 */
export function PostOptions({
  open,
  post,
  userId,
  onClose,
  onSave,
  onEdited,
}: {
  open: boolean;
  post: Post;
  userId: string;
  onClose: () => void;
  onSave: () => void;
  onEdited: (content: string) => void;
}) {
  const toast = useToast();
  const confirm = useConfirm();
  const qc = useQueryClient();
  const offline = useSaveOffline(
    post.video_url
      ? {
          url: post.video_url,
          title: post.content?.trim().slice(0, 80) || `${post.author.name}'s video`,
          thumb: null,
          kind: "post",
          id: post.id,
        }
      : null
  );
  const drop = useDropPost();
  const [mode, setMode] = useState<"menu" | "edit" | "report">("menu");
  useEffect(() => {
    if (open) setMode("menu");
  }, [open]);
  const mine = post.user_id === userId;
  const isAdmin = useStaff().staff;
  const close = () => {
    onClose();
  };

  // Deleting hides the post at once; it's only removed for good once the Undo has gone.
  const remove = async () => {
    close();
    const yes = await confirm({ title: "Delete this post?", body: "It's removed for everyone.", confirm: "Delete", danger: true });
    if (!yes) return;
    const saved = [...qc.getQueriesData({ queryKey: ["feed"] }), ...qc.getQueriesData({ queryKey: ["post-list"] })];
    drop(post.id);
    let undone = false;
    const timer = setTimeout(async () => {
      if (undone) return;
      const { error } = await supabase.from("posts").delete().eq("id", post.id).eq("user_id", userId);
      if (error) {
        saved.forEach(([key, data]) => qc.setQueryData(key, data));
        toast.show(friendlyError(error), "error");
      }
    }, 5200);
    toast.show("Post deleted", "default", {
      ms: 5000,
      action: {
        label: "Undo",
        onPress: () => {
          undone = true;
          clearTimeout(timer);
          saved.forEach(([key, data]) => qc.setQueryData(key, data));
        },
      },
    });
  };

  // Public or Friends, as on Facebook: it changes at once and goes back if saving fails.
  const updatePost = useUpdatePost();
  const changeAudience = async () => {
    close();
    const to = post.audience === "friends" ? "public" : "friends";
    updatePost(post.id, (p) => ({ ...p, audience: to }));
    try {
      await setPostAudience(userId, post.id, to);
      toast.show(to === "friends" ? "Only your friends can see this post now" : "Everyone can see this post now");
    } catch (e) {
      updatePost(post.id, (p) => ({ ...p, audience: post.audience }));
      toast.show(friendlyError(e), "error");
    }
  };

  // An admin removing someone else's post: it hides at once, with Undo for five seconds, and is
  // only removed for good once that has gone (the database can't bring a removed post back).
  const adminDrop = async () => {
    close();
    const yes = await confirm({
      title: "Remove this post?",
      body: `It's removed for everyone, ${post.author.name} included. You'll have a few seconds to undo it.`,
      confirm: "Remove",
      danger: true,
    });
    if (!yes) return;
    const saved = [...qc.getQueriesData({ queryKey: ["feed"] }), ...qc.getQueriesData({ queryKey: ["post-list"] })];
    drop(post.id);
    let undone = false;
    const timer = setTimeout(async () => {
      if (undone) return;
      try {
        await adminRemove("posts", post.id);
      } catch (e) {
        saved.forEach(([key, data]) => qc.setQueryData(key, data));
        toast.show(friendlyError(e), "error");
      }
    }, 5200);
    toast.show("Post removed", "default", {
      ms: 5000,
      action: {
        label: "Undo",
        onPress: () => {
          undone = true;
          clearTimeout(timer);
          saved.forEach(([key, data]) => qc.setQueryData(key, data));
        },
      },
    });
  };

  // Their posts leave your feed for 30 days; they aren't told, and you stay friends.
  const snooze = async () => {
    close();
    const first = post.author.name.split(" ")[0];
    try {
      await setSnoozed(qc, userId, post.user_id, true);
      toast.show(`You won't see ${first}'s posts for 30 days`, "default", {
        ms: 6000,
        action: {
          label: "Undo",
          onPress: () => {
            setSnoozed(qc, userId, post.user_id, false).catch((e) => toast.show(friendlyError(e), "error"));
          },
        },
      });
    } catch (e) {
      toast.show(friendlyError(e), "error");
    }
  };

  const block = async () => {
    close();
    const yes = await confirm({
      title: `Block ${post.author.name}?`,
      body: "You won't see each other's posts or messages, and they won't be told.",
      confirm: "Block",
      danger: true,
    });
    if (!yes) return;
    const { error } = await supabase.rpc("block_user", { _target: post.user_id });
    if (error) return toast.show(friendlyError(error), "error");
    drop(post.id);
    toast.show(`${post.author.name} is blocked`);
  };

  return (
    <Sheet open={open} onClose={close} height={mode === "menu" ? "fit" : 0.62} expandTo={mode === "menu" ? undefined : 0.92}>
      {mode === "menu" ? (
        <View style={{ paddingHorizontal: 8 }}>
          <Row
            icon={post.saved ? "BookmarkCheck" : "Bookmark"}
            label={post.saved ? "Remove from saved" : "Save post"}
            onPress={() => {
              close();
              onSave();
            }}
          />
          {!!post.content?.trim() && (
            <Row
              icon="Copy"
              label="Copy text"
              onPress={() => {
                close();
                Clipboard.setStringAsync(post.content).then(() => toast.show("Copied"));
              }}
            />
          )}
          {!!post.video_url && (
            <Row
              icon={offline.saved ? "CheckCircle" : "Download"}
              label={
                offline.pct !== null
                  ? `Saving… ${Math.round(offline.pct * 100)}%`
                  : offline.saved
                    ? "Remove offline copy"
                    : "Save for offline"
              }
              onPress={() => {
                close();
                offline.toggle();
              }}
            />
          )}
          <Row
            icon="Link"
            label="Copy link"
            onPress={() => {
              close();
              Clipboard.setStringAsync(`${WEB_URL}/post/${post.id}`).then(() => toast.show("Link copied"));
            }}
          />
          {mine ? (
            <>
              <Row
                icon="Pencil"
                label="Edit post"
                onPress={() => {
                  close();
                  // The full editor: words, photos, place, friends and audience.
                  router.push({ pathname: "/compose", params: { edit: post.id } });
                }}
              />
              {post.audience !== "friends" && (
                <Row
                  icon="Megaphone"
                  label="Boost post"
                  onPress={() => {
                    close();
                    router.push({ pathname: "/ads/new", params: { post: post.id } });
                  }}
                />
              )}
              <Row
                icon={post.audience === "friends" ? "Globe" : "Users"}
                label={post.audience === "friends" ? "Change audience to Public" : "Change audience to Friends"}
                onPress={changeAudience}
              />
              <Row icon="Trash2" label="Delete post" danger onPress={remove} />
            </>
          ) : (
            <>
              <Row
                icon="EyeOff"
                label="Hide post"
                onPress={() => {
                  close();
                  hidePost(post.id);
                }}
              />
              <Row icon="Clock" label={`Snooze ${post.author.name.split(" ")[0]} for 30 days`} onPress={snooze} />
              <Row icon="Flag" label="Report post" onPress={() => setMode("report")} />
              <Row icon="Ban" label={`Block ${post.author.name}`} danger onPress={block} />
              {isAdmin && <Row icon="Shield" label="Remove as admin" danger onPress={adminDrop} />}
            </>
          )}
        </View>
      ) : mode === "edit" ? (
        <EditPost
          post={post}
          onDone={(content) => {
            close();
            onEdited(content);
          }}
        />
      ) : (
        <ReportForm type="post" targetId={post.id} userId={userId} onDone={close} />
      )}
    </Sheet>
  );
}

function EditPost({ post, onDone }: { post: Post; onDone: (content: string) => void }) {
  const { colors } = useTheme();
  const toast = useToast();
  const [text, setText] = useState(post.content ?? "");
  const [saving, setSaving] = useState(false);
  const save = async () => {
    if (saving) return;
    setSaving(true);
    const content = text.trim();
    const { error } = await supabase.from("posts").update({ content }).eq("id", post.id);
    setSaving(false);
    if (error) return toast.show(friendlyError(error), "error");
    toast.show("Post updated", "success");
    onDone(content);
  };
  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: space.page, gap: 12, paddingBottom: 24 }}>
      <Text variant="sectionTitle">Edit post</Text>
      <TextInput
        value={text}
        onChangeText={setText}
        multiline
        autoFocus
        selectionColor={colors.primary}
        style={[styles.edit, { backgroundColor: colors.secondary, color: colors.foreground }]}
      />
      <Button
        label={saving ? "Saving…" : "Save"}
        full
        loading={saving}
        disabled={!text.trim() && !post.image_urls.length && !post.video_url}
        onPress={save}
      />
    </ScrollView>
  );
}

/** Why you're reporting a post or a reel; the report goes to the admin tools. */
export function ReportForm({
  type,
  targetId,
  userId,
  onDone,
}: {
  type: "post" | "reel";
  targetId: string;
  userId: string;
  onDone: () => void;
}) {
  const { colors } = useTheme();
  const toast = useToast();
  const [reason, setReason] = useState("");
  const [details, setDetails] = useState("");
  const [sending, setSending] = useState(false);
  const send = async () => {
    if (!reason || sending) return;
    setSending(true);
    const { error } = await supabase.from("reports").insert({
      reporter_id: userId,
      reported_type: type,
      reported_id: targetId,
      reason,
      description: details.trim() || null,
    });
    setSending(false);
    if (error) return toast.show(friendlyError(error), "error");
    toast.show(`Thanks. We'll look at this ${type}.`);
    onDone();
  };
  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: space.page, gap: 8, paddingBottom: 24 }}>
      <Text variant="sectionTitle">Why are you reporting this?</Text>
      {REASONS.map((r) => {
        const on = r === reason;
        return (
          <PressableScale
            key={r}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            scaleTo={0.98}
            onPress={() => {
              setReason(r);
            }}
            style={[styles.reason, { borderColor: on ? colors.foreground : colors.border }]}
          >
            <Text variant="body" style={{ flex: 1 }}>
              {r}
            </Text>
            {on && <Icon name="Check" size={18} color={colors.foreground} />}
          </PressableScale>
        );
      })}
      <TextInput
        value={details}
        onChangeText={setDetails}
        placeholder="Anything else we should know? (optional)"
        placeholderTextColor={colors.mutedForeground}
        multiline
        style={[styles.edit, { minHeight: 70, backgroundColor: colors.secondary, color: colors.foreground }]}
      />
      <Button label={sending ? "Sending…" : "Send report"} full loading={sending} disabled={!reason} onPress={send} />
    </ScrollView>
  );
}

function Row({ icon, label, onPress, danger }: { icon: IconName; label: string; onPress: () => void; danger?: boolean }) {
  const { colors } = useTheme();
  const tint = danger ? colors.destructive : colors.foreground;
  return (
    <PressableScale
      accessibilityRole="button"
      scaleTo={0.98}
      onPress={() => {
        onPress();
      }}
      style={styles.row}
    >
      <Icon name={icon} size={20} color={tint} />
      <Text variant="body" color={tint}>
        {label}
      </Text>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 12, paddingVertical: 14 },
  edit: {
    minHeight: 120,
    borderRadius: radius.field,
    padding: 12,
    fontFamily: fonts.sans,
    fontSize: 16,
    lineHeight: 22,
    textAlignVertical: "top",
  },
  reason: { flexDirection: "row", alignItems: "center", height: 48, paddingHorizontal: 14, borderRadius: 14, borderWidth: 1 },
});
