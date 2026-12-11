/**
 * Calls are app-wide: they ring on every screen and keep going while you move around.
 * One-to-one voice and video calls, compatible with the web app in both directions.
 */
import { router } from "expo-router";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { nativeCalls } from "../../../modules/ember-calls";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { IncomingCall } from "@/components/call/IncomingCall";
import { useConfirm } from "@/components/Confirm";
import { useToast } from "@/components/Toast";
import { onCallFromPush } from "@/lib/push";
import { supabase } from "@/lib/supabase";
import { useMyProfile, useUserId } from "@/lib/session";
import { pushRing, ring, RING_EVENTS, userCallTopic, type RingEvent } from "./signal";
import { startRingtone, stopRingtone } from "./ring";

export type CallPeer = { id: string; name: string; avatar?: string | null };
export type ActiveCall = { peer: CallPeer; isIncoming: boolean; isVoiceOnly: boolean; key: number };
export type Incoming = CallPeer & { isVoiceOnly: boolean };
export type CallEndReason = "hangup" | "no-answer" | "failed" | "no-media";

type CallsApi = {
  startCall: (peer: CallPeer, isVoiceOnly: boolean) => void;
  active: ActiveCall | null;
  endCall: (reason: CallEndReason) => void;
};

const CallsContext = createContext<CallsApi>({ startCall: () => {}, active: null, endCall: () => {} });
export const useCalls = () => useContext(CallsContext);

const RING_MS = 45_000;

export function CallProvider({ children }: { children: ReactNode }) {
  const me = useUserId();
  const profile = useMyProfile().data;
  const toast = useToast();
  const [incoming, setIncoming] = useState<Incoming | null>(null);
  const [active, setActive] = useState<ActiveCall | null>(null);
  const seq = useRef(0);
  // The listener is set up once per sign-in; it reads the latest state through refs.
  const state = useRef({ incoming, active });
  state.current = { incoming, active };

  const openCallScreen = () => setTimeout(() => router.push("/call"), 0);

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
    nativeCalls.showOverLockScreen(!!(active || incoming));
  }, [active, incoming]);

  const onRing = useCallback(
    (event: RingEvent, p: Record<string, unknown>) => {
      if (!me || p.to !== me) return;
      const from = String(p.from);
      const { incoming: inc, active: act } = state.current;
      switch (event) {
        case "call-request":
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
          break;
        case "call-ended":
          if (inc?.id === from) {
            toast.show(`Missed call from ${inc.name}`);
            setIncoming(null);
          }
          if (act?.peer.id === from) setActive(null);
          break;
        case "call-rejected":
          if (act?.peer.id === from) {
            toast.show(`${act.peer.name} declined the call`);
            setActive(null);
          }
          break;
        case "call-busy":
          if (act?.peer.id === from) {
            toast.show(`${act.peer.name} is on another call`);
            setActive(null);
          }
          break;
      }
    },
    [me, toast]
  );

  useEffect(() => {
    if (!me) {
      setIncoming(null);
      setActive(null);
      return;
    }
    const channel = supabase.channel(userCallTopic(me));
    for (const event of RING_EVENTS) channel.on("broadcast", { event }, ({ payload }) => onRing(event, payload));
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
      toast.show(`Missed call from ${incoming.name}`);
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
      if (state.current.active) {
        toast.show("You're already in a call");
        return;
      }
      ring(peer.id, "call-request", {
        from: me,
        fromName: profile?.full_name || "Someone",
        fromAvatar: profile?.avatar_url ?? null,
        isVoiceOnly,
      });
      pushRing(peer.id, "ring", isVoiceOnly);
      setActive({ peer, isIncoming: false, isVoiceOnly, key: ++seq.current });
      openCallScreen();
    },
    [me, profile, toast]
  );

  const accept = () => {
    if (!incoming) return;
    nativeCalls.cancelIncoming(incoming.id);
    setActive({ peer: incoming, isIncoming: true, isVoiceOnly: incoming.isVoiceOnly, key: ++seq.current });
    setIncoming(null);
    openCallScreen();
  };

  const decline = () => {
    if (incoming) nativeCalls.cancelIncoming(incoming.id);
    if (incoming && me) ring(incoming.id, "call-rejected", { from: me });
    setIncoming(null);
  };

  const endCall = useCallback(
    (reason: CallEndReason) => {
      const act = state.current.active;
      if (act && me) {
        ring(act.peer.id, "call-ended", { from: me });
        if (!act.isIncoming) pushRing(act.peer.id, "cancel");
        if (reason === "no-answer") toast.show(`${act.peer.name} didn't answer`);
        if (reason === "failed") toast.show("Call dropped. The connection was lost.", "error");
        if (reason === "no-media") toast.show("Ember can't use your microphone. Allow it in Settings to make calls.", "error");
      }
      setActive(null);
    },
    [me, toast]
  );

  useEffect(() => {
    const sub = nativeCalls.onAction(({ action }) => {
      if (action === "hangup" && state.current.active) endCall("hangup");
    });
    return () => sub.remove();
  }, [endCall]);

  const api = useMemo(() => ({ startCall, active, endCall }), [startCall, active, endCall]);

  return (
    <CallsContext.Provider value={api}>
      {children}
      {incoming && <IncomingCall call={incoming} onAccept={accept} onDecline={decline} />}
    </CallsContext.Provider>
  );
}
