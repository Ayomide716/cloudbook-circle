/**
 * Things shared into Ember from another app's Share menu: held here while you pick where they
 * go (a chat, your story or a new post), then handed to that screen.
 */
import { router } from "expo-router";
import { useEffect } from "react";
import type { AttachItem } from "@/components/chat/AttachPicker";
import { onShared, takeShared, type SharedIn } from "../../modules/ember-media";

let incoming: SharedIn | null = null;
let forChat: { items: AttachItem[]; text: string } | null = null;
let forStory: { uri: string; mime: string; video: boolean } | null = null;

export const sharedNow = () => incoming;

const media = (s: SharedIn) => s.items.filter((i) => i.mime.startsWith("image/") || i.mime.startsWith("video/"));

export function sharedText(s: SharedIn) {
  return [s.subject, s.text].filter((t) => t && t.trim()).join("\n").trim();
}

/** Signed in: listens for shares and opens the "Send to" screen. */
export function useShareIn(signedIn: boolean) {
  useEffect(() => {
    if (!signedIn) return;
    const open = (s: SharedIn | null) => {
      if (!s || (!s.items.length && !s.text)) return;
      incoming = s;
      setTimeout(() => router.push("/share"), 300);
    };
    takeShared().then(open);
    const sub = onShared(open);
    return () => sub.remove();
  }, [signedIn]);
}

export function sendSharedToChat(): { items: AttachItem[]; text: string } | null {
  const s = incoming;
  if (!s) return null;
  incoming = null;
  forChat = {
    items: media(s).map((m, i) => ({
      key: `shared-${Date.now()}-${i}`,
      uri: m.uri,
      width: 0,
      height: 0,
      video: m.mime.startsWith("video/"),
      duration: 0,
      mime: m.mime,
    })),
    text: sharedText(s),
  };
  return forChat;
}

export function takeSharedForChat() {
  const c = forChat;
  forChat = null;
  return c;
}

export function sendSharedToStory() {
  const s = incoming;
  const first = s ? media(s)[0] : undefined;
  if (!first) return false;
  incoming = null;
  forStory = { uri: first.uri, mime: first.mime, video: first.mime.startsWith("video/") };
  return true;
}

export function takeSharedForStory() {
  const s = forStory;
  forStory = null;
  return s;
}

/** Photos for a new post (videos and text go too: the composer takes text from its param). */
export function sendSharedToPost() {
  const s = incoming;
  if (!s) return null;
  incoming = null;
  return { photos: media(s).filter((m) => m.mime.startsWith("image/")).map((m) => ({ uri: m.uri, width: 0, height: 0 })), text: sharedText(s) };
}
