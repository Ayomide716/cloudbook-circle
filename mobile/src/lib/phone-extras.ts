/**
 * Small things Ember sets on the phone itself: the shortcuts when you hold its icon, and the
 * home screen widget (unread chats, birthdays today, a memory), refreshed as Ember is used.
 */
import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { AppState } from "react-native";
import { setShortcuts, updateWidget } from "../../modules/ember-media";
import { useBirthdaysToday } from "./birthdays";
import type { Conversation } from "./chats";
import { useMemories, yearsAgo } from "./memories";

let shortcutsSet = false;

export function usePhoneExtras(me: string | null) {
  useEffect(() => {
    if (!me || shortcutsSet) return;
    shortcutsSet = true;
    setShortcuts([
      { id: "post", label: "New post", path: "compose" },
      { id: "story", label: "Add to story", path: "story-new" },
      { id: "chats", label: "Chats", path: "chats" },
      { id: "search", label: "Search", path: "search" },
    ]);
  }, [me]);

  const chats = useQuery<Conversation[]>({ queryKey: ["chats", me], enabled: false }).data;
  const birthdays = useBirthdaysToday(me);
  const memories = useMemories(me).data;
  const unread = (chats ?? []).filter((c) => c.unread > 0).length;
  const bday =
    birthdays.length === 0
      ? ""
      : birthdays.length === 1
        ? `🎂 ${birthdays[0].name.split(" ")[0]}'s birthday today`
        : `🎂 ${birthdays.length} birthdays today`;
  const memory = memories?.length ? `On this day · ${yearsAgo(memories[0].years)}` : "";

  useEffect(() => {
    if (!me) return;
    updateWidget(unread, bday, memory);
  }, [me, unread, bday, memory]);

  // Signed out: the widget shows nothing of the last person.
  useEffect(() => {
    if (me) return;
    updateWidget(0, "", "");
  }, [me]);

  useEffect(() => {
    if (!me) return;
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "background") updateWidget(unread, bday, memory);
    });
    return () => sub.remove();
  }, [me, unread, bday, memory]);
}
