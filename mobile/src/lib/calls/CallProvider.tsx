/**
 * Calls are app-wide: they ring on every screen and keep going while you move around.
 * One-to-one voice and video calls, compatible with the web app in both directions, and group
 * calls (see ./group), which ring the group's members the way the website does.
 */
import { router } from "expo-router";
import { AppState } from "react-native";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { nativeCalls } from "../../../modules/ember-calls";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { IncomingCall } from "@/components/call/IncomingCall";
import { useConfirm } from "@/components/Confirm";
import { useToast } from "@/components/Toast";
import { onCallFromPush } from "@/lib/push";
import { supabase } from "@/lib/supabase";
import { useMyProfile, useUserId } from "@/lib/session";
import type { GroupCallInfo, GroupEndReason } from "./group";
import { pushRing, pushRingGroup, ring, ringGroup, RING_EVENTS, userCallTopic, type RingEvent } from "./signal";
import { dropLog, finishLog, markAnswered as logAnswered, startLog, type CallStatus } from "./history";
import { startRingtone, stopRingtone } from "./ring";

export type CallPeer = { id: string; name: string; avatar?: string | null };
export type ActiveCall = { peer: CallPeer; isIncoming: boolean; isVoiceOnly: boolean; key: number };
export type Incoming = CallPeer & {
  isVoiceOnly: boolean;
  /** A group call's invite: the group, and the second line ("Ayo started a group call"). */
  group?: { id: string; name: string };
  label?: string;
};
export type CallEndReason = "hangup" | "no-answer" | "failed" | "no-media";

type CallsApi = {
  startCall: (peer: CallPeer, isVoiceOnly: boolean) => void;
  active: ActiveCall | null;
  endCall: (reason: CallEndReason) => void;
  /** Starts a group call and rings the other members. */
  startGroupCall: (group: { id: string; name: string }, isVoiceOnly: boolean, memberIds: string[]) => void;
  /** Joins a group call that's already going. */
  joinGroupCall: (group: { id: string; name: string }, isVoiceOnly: boolean) => void;
  group: GroupCallInfo | null;
  leaveGroupCall: (reason: GroupEndReason) => void;
  /** The person you're calling: their phone is ringing (until then the screen says Calling…). */
  peerRinging: boolean;
  /** Your call was answered: it goes in the call history as answered, timed from now. */
  callAnswered: (key: number) => void;
};

const CallsContext = createContext<CallsApi>({
  startCall: () => {},
  active: null,
  endCall: () => {},
  startGroupCall: () => {},
  joinGroupCall: () => {},
  group: null,
  leaveGroupCall: () => {},
  peerRinging: false,
  callAnswered: () => {},
});
export const useCalls = () => useContext(CallsContext);

const RING_MS = 45_000;

export function CallProvider({ children }: { children: ReactNode }) {
  const me = useUserId();
  const profile = useMyProfile().data;
  const toast = useToast();
  const [incoming, setIncoming] = useState<Incoming | null>(null);
  const [active, setActive] = useState<ActiveCall | null>(null);
  const [group, setGroup] = useState<GroupCallInfo | null>(null);
  const [peerRinging, setPeerRinging] = useState(false);
  useEffect(() => setPeerRinging(false), [active?.key]);
  const seq = useRef(0);
  // Call history entries for calls you made, by call: saved as the call goes.
  const logs = useRef(new Map<number, { id: Promise<string | null>; answeredAt?: number }>());
  const closeLog = useCallback((key: number | undefined, status: CallStatus) => {
    if (key === undefined) return;
    const l = logs.current.get(key);
    if (!l) return;
    logs.current.delete(key);
    finishLog(l.id, { answeredAt: l.answeredAt, status });
  }, []);
  const callAnswered = useCallback((key: number) => {
    const l = logs.current.get(key);
    if (!l || l.answeredAt) return;
    l.answeredAt = Date.now();
    logAnswered(l.id);
  }, []);
  // The listener is set up once per sign-in; it reads the latest state through refs.
  const state = useRef({ incoming, active, group });
  state.current = { incoming, active, group };

  const openCallScreen = () => setTimeout(() => router.push("/call"), 0);
  const openGroupScreen = () => setTimeout(() => router.push("/group-call"), 0);

  // Android 14 asks once whether an app may ring over the lock screen; ask, kindly, if it's off.
  const confirm = useConfirm();
  useEffect(() => {
    if (!me || nativeCalls.canRingFullScreen()) return;
    AsyncStorage.getItem("ember.asked-full-screen").then(async (asked) => {
      if (asked) return;
      await AsyncStorage.setItem("ember.asked-full-screen", "1");
      const yes = await confirm({
        title: "Let calls ring on your lock screen?",
        body: "Android needs your OK for Ember to show incoming calls full screen, like a phone call. Turn on Ember in the next screen.",
        confirm: "Open settings",
        cancel: "Not now",
      });
      if (yes) nativeCalls.openFullScreenSettings();
    });
  }, [me, confirm]);

  // While a call rings or is on, it shows over the lock screen; Hang up on Android's
  // ongoing-call notification ends it.
  useEffect(() => {
    nativeCalls.showOverLockScreen(!!(active || incoming || group));
  }, [active, incoming, group]);

  // A call that starts ringing while Ember is open keeps ringing when you leave the app:
  // Android's own call screen (Answer, Decline) takes over until you come back.
  useEffect(() => {
    if (!incoming) return;
    let shown = false;
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "background" && !shown) {
        shown = nativeCalls.showIncoming(incoming.id, incoming.name, !incoming.isVoiceOnly, {
          type: "call",
          callerId: incoming.id,
          callerName: incoming.name,
          callerAvatar: incoming.avatar ?? "",
          isVoiceOnly: incoming.isVoiceOnly ? "1" : "0",
          sentAt: String(Date.now()),
          ...(incoming.group ? { groupId: incoming.group.id, groupName: incoming.group.name } : {}),
        });
      } else if (state === "active" && shown) {
        nativeCalls.cancelIncoming(incoming.id);
        shown = false;
      }
    });
    return () => sub.remove();
  }, [incoming]);

  const onRing = useCallback(
    (event: RingEvent | "group-call-started", p: Record<string, unknown>) => {
      if (!me || p.to !== me) return;
      const from = String(p.from);
      const { incoming: inc, active: act, group: grp } = state.current;
      switch (event) {
        case "group-call-started": {
          const gid = String(p.groupId);
          if (act || inc || grp?.id === gid) return;
          const groupName = String(p.groupName || "your group");
          const fromName = String(p.fromName || "Someone");
          setIncoming({
            id: `group:${gid}`,
            name: groupName,
            avatar: (p.fromAvatar as string | null) ?? null,
            isVoiceOnly: !!p.isVoiceOnly,
            group: { id: gid, name: groupName },
            label: `${fromName.split(" ")[0]} started a group ${p.isVoiceOnly ? "voice" : "video"} call`,
          });
          break;
        }
        case "call-request":
          // You both called each other at the same moment: one call, not two fighting over the
          // camera. The person whose id sorts first stays the caller; the other phone quietly
          // turns its own call into answering theirs.
          if (act && act.peer.id === from && !act.isIncoming) {
            if (me < from) return;
            pushRing(from, "cancel");
            const l = logs.current.get(act.key);
            logs.current.delete(act.key);
            dropLog(l?.id);
            setActive({
              peer: act.peer,
              isIncoming: true,
              isVoiceOnly: act.isVoiceOnly && !!p.isVoiceOnly,
              key: ++seq.current,
            });
            return;
          }
          if (act || (inc && inc.id !== from)) {
            ring(from, "call-busy", { from: me });
            return;
          }
          setIncoming({
            id: from,
            name: String(p.fromName || "Someone"),
            avatar: (p.fromAvatar as string | null) ?? null,
            isVoiceOnly: !!p.isVoiceOnly,
          });
          // Tell the caller this phone is ringing, so their screen changes from Calling to Ringing.
          ring(from, "call-ringing", { from: me });
          break;
        case "call-ringing":
          if (act?.peer.id === from && !act.isIncoming) setPeerRinging(true);
          break;
        case "call-ended":
          if (inc?.id === from) {
            toast.show(`Missed call from ${inc.name}`);
            setIncoming(null);
          }
          if (act?.peer.id === from) {
            if (!act.isIncoming) closeLog(act.key, "missed");
            setActive(null);
          }
          break;
        case "call-answered":
          // Answered on another of your devices: this one stops ringing, quietly.
          if (inc?.id === from && !act) {
            nativeCalls.cancelIncoming(from);
            setIncoming(null);
          }
          break;
        case "call-rejected":
          if (act?.peer.id === from) {
            toast.show(`${act.peer.name} declined the call`);
            closeLog(act.key, "declined");
            setActive(null);
          }
          break;
        case "call-busy":
          if (act?.peer.id === from) {
            toast.show(`${act.peer.name} is on another call`);
            closeLog(act.key, "busy");
            setActive(null);
          }
          break;
      }
    },
    [me, toast, closeLog]
  );

  useEffect(() => {
    if (!me) {
      setIncoming(null);
      setActive(null);
      return;
    }
    const channel = supabase.channel(userCallTopic(me));
    for (const event of RING_EVENTS) channel.on("broadcast", { event }, ({ payload }) => onRing(event, payload));
    channel.on("broadcast", { event: "group-call-started" }, ({ payload }) => onRing("group-call-started", payload));
    channel.subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [me, onRing]);

  // A call that rang while Ember was closed: answered, declined or tapped on its notification.
  useEffect(() => {
    if (!me) return;
    return onCallFromPush((c, action) => {
      if (c.callerId === me || state.current.active) return;
      // A group call that rang with Ember closed.
      if (c.groupId) {
        if (state.current.group?.id === c.groupId || action === "decline") return;
        const g = { id: c.groupId, name: c.groupName || "your group" };
        if (action === "answer") return joinRef.current(g, c.isVoiceOnly === "1");
        setIncoming({
          id: `group:${g.id}`,
          name: g.name,
          avatar: c.callerAvatar || null,
          isVoiceOnly: c.isVoiceOnly === "1",
          group: g,
          label: `${(c.groupFrom || "Someone").split(" ")[0]} started a group ${c.isVoiceOnly === "1" ? "voice" : "video"} call`,
        });
        return;
      }
      const peer: Incoming = {
        id: c.callerId,
        name: c.callerName || "Someone",
        avatar: c.callerAvatar || null,
        isVoiceOnly: c.isVoiceOnly === "1",
      };
      if (action === "decline") {
        ring(peer.id, "call-rejected", { from: me });
        return;
      }
      if (action === "answer") {
        setIncoming(null);
        setActive({ peer, isIncoming: true, isVoiceOnly: peer.isVoiceOnly, key: ++seq.current });
        openCallScreen();
        return;
      }
      setIncoming(peer);
    });
  }, [me]);

  // Ring while a call is waiting, and give up after a while.
  useEffect(() => {
    if (!incoming) return;
    startRingtone();
    const t = setTimeout(() => {
      toast.show(incoming.group ? `Missed a group call in ${incoming.name}` : `Missed call from ${incoming.name}`);
      setIncoming(null);
    }, RING_MS);
    return () => {
      clearTimeout(t);
      stopRingtone();
    };
  }, [incoming, toast]);

  const startCall = useCallback(
    (peer: CallPeer, isVoiceOnly: boolean) => {
      if (!me) return;
      if (state.current.active || state.current.group) {
        toast.show("You're already in a call");
        return;
      }
      // They're calling you right now: calling them back answers their call.
      const inc = state.current.incoming;
      if (inc && inc.id === peer.id && !inc.group) {
        nativeCalls.cancelIncoming(inc.id);
        setIncoming(null);
        setActive({ peer: inc, isIncoming: true, isVoiceOnly: inc.isVoiceOnly && isVoiceOnly, key: ++seq.current });
        openCallScreen();
        return;
      }
      ring(peer.id, "call-request", {
        from: me,
        fromName: profile?.full_name || "Someone",
        fromAvatar: profile?.avatar_url ?? null,
        isVoiceOnly,
      });
      pushRing(peer.id, "ring", isVoiceOnly);
      const key = ++seq.current;
      logs.current.set(key, { id: startLog(peer.id, me, !isVoiceOnly) });
      setActive({ peer, isIncoming: false, isVoiceOnly, key });
      openCallScreen();
    },
    [me, profile, toast]
  );

  const accept = () => {
    if (!incoming) return;
    if (incoming.group) {
      setGroup({ ...incoming.group, isVoiceOnly: incoming.isVoiceOnly });
      setIncoming(null);
      openGroupScreen();
      return;
    }
    nativeCalls.cancelIncoming(incoming.id);
    setActive({ peer: incoming, isIncoming: true, isVoiceOnly: incoming.isVoiceOnly, key: ++seq.current });
    setIncoming(null);
    openCallScreen();
  };

  const decline = () => {
    if (incoming?.group) return setIncoming(null);
    if (incoming) nativeCalls.cancelIncoming(incoming.id);
    if (incoming && me) ring(incoming.id, "call-rejected", { from: me });
    setIncoming(null);
  };

  const joinGroupCall = useCallback(
    (g: { id: string; name: string }, isVoiceOnly: boolean, started = false) => {
      if (state.current.active) {
        toast.show("You're already in a call");
        return;
      }
      if (state.current.group?.id !== g.id) setGroup({ ...g, isVoiceOnly, started });
      setIncoming((inc) => (inc?.group ? null : inc));
      openGroupScreen();
    },
    [toast]
  );

  const joinRef = useRef(joinGroupCall);
  joinRef.current = joinGroupCall;

  const startGroupCall = useCallback(
    (g: { id: string; name: string }, isVoiceOnly: boolean, memberIds: string[]) => {
      if (!me || state.current.active) {
        if (state.current.active) toast.show("You're already in a call");
        return;
      }
      pushRingGroup(
        g,
        memberIds.filter((x) => x !== me),
        isVoiceOnly
      );
      ringGroup(
        memberIds.filter((x) => x !== me),
        {
          from: me,
          fromName: profile?.full_name || "Someone",
          fromAvatar: profile?.avatar_url ?? null,
          groupId: g.id,
          groupName: g.name,
          isVoiceOnly,
        }
      );
      joinGroupCall(g, isVoiceOnly, true);
    },
    [me, profile, toast, joinGroupCall]
  );

  const leaveGroupCall = useCallback(
    (reason: GroupEndReason) => {
      if (reason === "no-media") toast.show("Ember can't use your microphone. Allow it in Settings to make calls.", "error");
      if (reason === "unavailable") toast.show("Group calls aren't switched on yet.", "error");
      if (reason === "failed") toast.show("Call dropped. The connection was lost.", "error");
      setGroup(null);
    },
    [toast]
  );

  const endCall = useCallback(
    (reason: CallEndReason) => {
      const act = state.current.active;
      if (act && me) {
        ring(act.peer.id, "call-ended", { from: me });
        if (!act.isIncoming) pushRing(act.peer.id, "cancel");
        if (reason === "no-answer") toast.show(`${act.peer.name} didn't answer`);
        if (reason === "failed") toast.show("Call dropped. The connection was lost.", "error");
        if (reason === "no-media") toast.show("Ember can't use your microphone. Allow it in Settings to make calls.", "error");
        if (!act.isIncoming) closeLog(act.key, "missed");
      }
      setActive(null);
    },
    [me, toast, closeLog]
  );

  useEffect(() => {
    const sub = nativeCalls.onAction(({ action }) => {
      if (action === "hangup" && state.current.active) endCall("hangup");
      else if (action === "hangup" && state.current.group) leaveGroupCall("left");
      // An earbud or headset press: answers a ringing call, or ends the one that's on.
      else if (action === "button") {
        if (buttons.current.incoming) buttons.current.accept();
        else if (state.current.active) endCall("hangup");
        else if (state.current.group) leaveGroupCall("left");
      }
    });
    return () => sub.remove();
  }, [endCall, leaveGroupCall]);

  const buttons = useRef({ incoming: false, accept: () => {} });
  buttons.current = { incoming: !!incoming, accept };
  const listening = !!incoming || !!active || !!group;
  useEffect(() => {
    nativeCalls.headsetButtons(listening);
    return () => nativeCalls.headsetButtons(false);
  }, [listening]);

  const api = useMemo(
    () => ({ startCall, active, endCall, startGroupCall, joinGroupCall, group, leaveGroupCall, peerRinging, callAnswered }),
    [startCall, active, endCall, startGroupCall, joinGroupCall, group, leaveGroupCall, peerRinging, callAnswered]
  );

  return (
    <CallsContext.Provider value={api}>
      {children}
      {incoming && <IncomingCall call={incoming} onAccept={accept} onDecline={decline} />}
    </CallsContext.Provider>
  );
}
