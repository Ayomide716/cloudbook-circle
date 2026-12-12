/**
 * A group call on the phone: everyone sends their sound and video to Cloudflare once and pulls
 * everyone else's (see @shared/sfu). Who is in the call comes from Realtime presence on
 * `group-call-<group id>`, the same room the website uses, so people who drop out disappear on
 * their own. Video is sent small (360p) so a call of several people stays light on data.
 */
import type { RealtimeChannel } from "@supabase/supabase-js";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import InCallManager from "react-native-incall-manager";
import { mediaDevices, MediaStream, RTCPeerConnection } from "react-native-webrtc";
import { SfuCall, sfuReady, type SfuPublished } from "@shared/sfu";
import { supabase } from "@/lib/supabase";
import { iceServers, loadIceServers } from "./ice";
import { askPermissions } from "./session";
import { freshChannel } from "./signal";

/** `started`: you started it (and hear the waiting chime until someone joins). */
export type GroupCallInfo = { id: string; name: string; isVoiceOnly: boolean; started?: boolean };

/** What each person shares about themselves (the website sends the same, plus `sfu`). */
type Presence = { name: string; avatar: string | null; audio: boolean; video: boolean; screen: boolean; sfu?: SfuPublished };

export type GroupPeer = Presence & { userId: string; stream: MediaStream | null };

export type GroupEndReason = "left" | "no-media" | "unavailable" | "failed";

async function sfuRequest(body: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke("sfu", { body });
  if (error) {
    const ctx = (error as { context?: Response }).context;
    const detail = ctx ? await ctx.json().catch(() => null) : null;
    const err = new Error(detail?.error ?? "Couldn't reach the call.") as Error & { status?: number };
    err.status = ctx?.status;
    throw err;
  }
  return data;
}

/** Whether group calls are switched on (the sfu function has Cloudflare's keys). */
export function useGroupCallsReady() {
  return (
    useQuery({
      queryKey: ["group-calls-ready"],
      queryFn: () => sfuReady(sfuRequest),
      staleTime: 60 * 60 * 1000,
    }).data ?? false
  );
}

export function useGroupCall(
  call: GroupCallInfo,
  me: { id: string; name: string; avatar: string | null },
  onEnd: (reason: GroupEndReason) => void
) {
  const [peers, setPeers] = useState<GroupPeer[]>([]);
  const [local, setLocal] = useState<MediaStream | null>(null);
  const [mic, setMic] = useState(true);
  const [camera, setCamera] = useState(!call.isVoiceOnly);
  const [speaker, setSpeaker] = useState(!call.isVoiceOnly);
  const [front, setFront] = useState(true);
  const [seconds, setSeconds] = useState(0);
  const [joined, setJoined] = useState(false);

  const stream = useRef<MediaStream | null>(null);
  const sfu = useRef<SfuCall | null>(null);
  const channel = useRef<RealtimeChannel | null>(null);
  const presence = useRef<Presence>({ name: me.name, avatar: me.avatar, audio: true, video: !call.isVoiceOnly, screen: false });
  // Each person's pulled tracks, by their session; a fresh MediaStream each time one is added.
  const tracks = useRef(new Map<string, { audio?: unknown; video?: unknown }>());
  const streams = useRef(new Map<string, MediaStream>());
  const latest = useRef<Record<string, Presence>>({});
  const ended = useRef(false);
  const onEndRef = useRef(onEnd);
  onEndRef.current = onEnd;

  const render = () => {
    const list = Object.entries(latest.current)
      .filter(([id]) => id !== me.id)
      .map(([userId, p]) => ({ ...p, userId, stream: (p.sfu && streams.current.get(p.sfu.sessionId)) || null }));
    setPeers(list);
  };

  const end = (reason: GroupEndReason) => {
    if (ended.current) return;
    ended.current = true;
    onEndRef.current(reason);
  };

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null;
    (async () => {
      if (!(await askPermissions(!call.isVoiceOnly))) return end("no-media");
      let s: MediaStream;
      try {
        s = await mediaDevices.getUserMedia({
          audio: true,
          video: call.isVoiceOnly ? false : { facingMode: "user", width: 640, height: 360, frameRate: 24 },
        });
      } catch {
        try {
          s = await mediaDevices.getUserMedia({ audio: true, video: false });
          setCamera(false);
          presence.current.video = false;
        } catch {
          return end("no-media");
        }
      }
      if (ended.current) return s.getTracks().forEach((t) => t.stop());
      stream.current = s;
      setLocal(s);
      try {
        InCallManager.start({ media: call.isVoiceOnly ? "audio" : "video", auto: true });
        InCallManager.setKeepScreenOn(true);
        InCallManager.setForceSpeakerphoneOn(!call.isVoiceOnly);
      } catch {
        /* fine */
      }

      await loadIceServers();
      const room = new SfuCall({
        request: sfuRequest,
        createPeer: (config) => new RTCPeerConnection(config as never) as never,
        // Cloudflare's own STUN comes first; the relay helps on networks that block direct calls.
        iceServers: iceServers().filter((x) => String(x.urls).includes("turn")),
        onTrack: (sessionId, _name, track) => {
          const t = track as { kind: string };
          const got = tracks.current.get(sessionId) ?? {};
          got[t.kind === "video" ? "video" : "audio"] = track;
          tracks.current.set(sessionId, got);
          streams.current.set(sessionId, new MediaStream([got.audio, got.video].filter(Boolean) as never));
          render();
        },
        onFailed: () => end("failed"),
      });
      sfu.current = room;
      try {
        await room.start();
        presence.current.sfu = await room.publish({
          audio: s.getAudioTracks()[0] as never,
          video: (s.getVideoTracks()[0] as never) ?? null,
        });
      } catch (e) {
        const status = (e as { status?: number }).status;
        return end(status === 503 || status === 404 ? "unavailable" : "failed");
      }
      if (ended.current) return;

      const ch = await freshChannel(`group-call-${call.id}`, { config: { presence: { key: me.id } } });
      channel.current = ch;
      ch.on("presence", { event: "sync" }, () => {
        const state = ch.presenceState<Presence>();
        const next: Record<string, Presence> = {};
        for (const [id, metas] of Object.entries(state)) {
          const p = metas[metas.length - 1];
          if (p) next[id] = p;
        }
        const before = latest.current;
        latest.current = next;
        for (const [id, p] of Object.entries(next)) {
          if (id !== me.id && p.sfu) room.pull(p.sfu).catch(() => {});
        }
        for (const [id, p] of Object.entries(before)) {
          const gone = !next[id] || next[id].sfu?.sessionId !== p.sfu?.sessionId;
          if (gone && p.sfu) {
            room.drop(p.sfu.sessionId).catch(() => {});
            tracks.current.delete(p.sfu.sessionId);
            streams.current.delete(p.sfu.sessionId);
          }
        }
        render();
      });
      ch.subscribe(async (status) => {
        if (status === "SUBSCRIBED") {
          await ch.track(presence.current);
          setJoined(true);
          timer ??= setInterval(() => setSeconds((x) => x + 1), 1000);
        }
      });
    })();

    return () => {
      ended.current = true;
      if (timer) clearInterval(timer);
      const ch = channel.current;
      if (ch) {
        ch.untrack().catch(() => {});
        supabase.removeChannel(ch);
      }
      sfu.current?.close();
      stream.current?.getTracks().forEach((t) => t.stop());
      try {
        InCallManager.stop();
      } catch {
        /* fine */
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [call.id]);

  const share = (change: Partial<Presence>) => {
    presence.current = { ...presence.current, ...change };
    channel.current?.track(presence.current).catch(() => {});
  };

  const toggleMic = () => {
    const t = stream.current?.getAudioTracks()[0];
    if (!t) return;
    t.enabled = !t.enabled;
    setMic(t.enabled);
    share({ audio: t.enabled });
  };
  const toggleCamera = () => {
    const t = stream.current?.getVideoTracks()[0];
    if (!t) return;
    t.enabled = !t.enabled;
    setCamera(t.enabled);
    share({ video: t.enabled });
  };
  const flip = () => {
    const t = stream.current?.getVideoTracks()[0];
    if (!t) return;
    t._switchCamera();
    setFront((f) => !f);
  };
  const toggleSpeaker = () =>
    setSpeaker((on) => {
      try {
        InCallManager.setForceSpeakerphoneOn(!on);
      } catch {
        /* fine */
      }
      return !on;
    });

  return {
    peers,
    local,
    mic,
    camera,
    hasCamera: !!stream.current?.getVideoTracks().length,
    speaker,
    front,
    seconds,
    joined,
    toggleMic,
    toggleCamera,
    flip,
    toggleSpeaker,
    leave: () => end("left"),
  };
}

/**
 * Who is in a group's call, watched without joining it, so the group page can show "In a call ·
 * Join". Off while you're in that call yourself: both would use the same room.
 */
export function useGroupCallPeople(groupId: string | undefined, enabled: boolean) {
  const [people, setPeople] = useState<{ userId: string; name: string; avatar: string | null; video: boolean }[]>([]);
  useEffect(() => {
    setPeople([]);
    if (!groupId || !enabled) return;
    let cancelled = false;
    let ch: RealtimeChannel | null = null;
    freshChannel(`group-call-${groupId}`).then((c) => {
      if (cancelled) return void supabase.removeChannel(c);
      ch = c;
      c.on("presence", { event: "sync" }, () => {
        const state = c.presenceState<Presence>();
        setPeople(
          Object.entries(state).map(([userId, metas]) => {
            const m = metas[metas.length - 1];
            return { userId, name: m.name, avatar: m.avatar, video: m.video };
          })
        );
      }).subscribe();
    });
    return () => {
      cancelled = true;
      if (ch) supabase.removeChannel(ch);
    };
  }, [groupId, enabled]);
  return people;
}
