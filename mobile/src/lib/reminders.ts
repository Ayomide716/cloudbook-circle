/**
 * Morning reminders kept on the phone itself (no server needed): friends' birthdays at 9 AM and
 * "You have memories from today" at 9:30, for the next four weeks. Worked out again each day the
 * app is opened, so a new friend or a new birthday is picked up.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Notifications from "expo-notifications";
import { birthdayOn, fetchFriendBirthdays } from "./birthdays";
import { memoryIdsOn, myPostStamps } from "./memories";
import { getPrefs, prefsReady } from "./prefs";

const PREFIX = "ember-reminder-";
const DAYS = 28;
const LAST_KEY = "ember.reminders.at";

function at(day: Date, h: number, m: number) {
  const d = new Date(day);
  d.setHours(h, m, 0, 0);
  return d;
}

/** Cancels Ember's reminders and sets them again from today. Safe to call often. */
export async function scheduleReminders(me: string, force = false) {
  await prefsReady;
  const today = new Date().toDateString();
  if (!force && (await AsyncStorage.getItem(LAST_KEY)) === `${me}:${today}`) return;
  const perm = await Notifications.getPermissionsAsync();
  if (!perm.granted) return;

  const all = await Notifications.getAllScheduledNotificationsAsync();
  await Promise.all(
    all.filter((n) => n.identifier.startsWith(PREFIX)).map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier))
  );

  const prefs = getPrefs();
  const now = new Date();
  const jobs: Promise<unknown>[] = [];
  const schedule = (id: string, when: Date, title: string, body: string, url: string) => {
    if (when.getTime() <= Date.now() + 60_000) return;
    jobs.push(
      Notifications.scheduleNotificationAsync({
        identifier: PREFIX + id,
        content: { title, body, data: { url }, sound: false },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: when, channelId: "ember_reminders" },
      }).catch(() => {})
    );
  };

  if (prefs.birthdayReminders) {
    const friends = await fetchFriendBirthdays(me).catch(() => []);
    for (let i = 0; i < DAYS; i++) {
      const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
      const theirs = friends.filter((f) => {
        const b = birthdayOn(f.birthday, day.getFullYear());
        return b.getMonth() === day.getMonth() && b.getDate() === day.getDate();
      });
      if (!theirs.length) continue;
      const first = theirs[0].name.split(" ")[0];
      const title =
        theirs.length === 1 ? `🎂 It's ${first}'s birthday today` : `🎂 ${first} and ${theirs.length - 1} more have birthdays today`;
      const url = theirs.length === 1 ? `/messages?user=${theirs[0].id}` : "/";
      schedule(`bday-${day.toDateString()}`, at(day, 9, 0), title, "Send them a wish.", url);
    }
  }

  if (prefs.memoryReminders) {
    const list = await myPostStamps(me).catch(() => []);
    for (let i = 0; i < DAYS; i++) {
      const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
      const n = memoryIdsOn(list, day).length;
      if (!n) continue;
      schedule(
        `memory-${day.toDateString()}`,
        at(day, 9, 30),
        "You have memories from today",
        n === 1 ? "Look back at a post from this day." : `Look back at ${n} posts from this day.`,
        "/memories"
      );
    }
  }

  await Promise.all(jobs);
  await AsyncStorage.setItem(LAST_KEY, `${me}:${today}`);
}
