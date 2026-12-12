/**
 * One call's media and connection, ported from the web app's VideoCall so the two speak the
 * same language on the same channel: "ready", then the caller's offer, the answer, ICE
 * candidates, and "media-state" when a mic or camera turns on or off.
 */
import type { RealtimeChannel } from "@supabase/supabase-js";
import { useCallback, useEffect, useRef, useState } from "react";
import { PermissionsAndroid, Platform } from "react-native";
import InCallManager from "react-native-incall-manager";
import { startRingback, stopRingback } from "./ring";
import {
  mediaDevices,
  MediaStream,
  MediaStreamTrack,
  RTCIceCandidate,
  RTCPeerConnection,
  RTCSessionDescription,
} from "react-native-webrtc";
import { nativeCalls } from "../../../modules/ember-calls";
import { supabase } from "@/lib/supabase";
import type { ActiveCall, CallEndReason } from "./CallProvider";
import { iceServers, loadIceServers } from "./ice";
import { callRoom, freshChannel, pushRing, ring } from "./signal";

/** Stops a track and lets the phone go of it (a stopped screen track still keeps Android sharing). */
function releaseTrack(t: MediaStreamTrack | null | undefined) {
  if (!t) return;
  try {
    t.stop();
    (t as unknown as { release?: () => void }).release?.();
  } catch {
    // Already let go.
  }
}

type MediaState = { audio: boolean; video: boolean; screen: boolean };
type SignalBody =
  | { type: "offer" | "answer"; payload: { type: string; sdp: string } }
  | { type: "ice-candidate"; payload: { candidate: string; sdpMid?: string | null; sdpMLineIndex?: number | null } }
  | { type: "ready"; payload: Record<string, never> }
  | { type: "media-state"; payload: MediaState };
type SignalMessage = SignalBody & { from: string; to: string };

export type CallStatus = "ringing" | "connecting" | "connected" | "reconnecting";

export async function askPermissions(video: boolean) {
  if (Platform.OS !== "android") return true;
  const want = [PermissionsAndroid.PERMISSIONS.RECORD_AUDIO, ...(video ? [PermissionsAndroid.PERMISSIONS.CAMERA] : [])];
  const res = await PermissionsAndroid.requestMultiple(want);
  return res[PermissionsAndroid.PERMISSIONS.RECORD_AUDIO] === PermissionsAndroid.RESULTS.GRANTED;
}

export function useCallSession(call: ActiveCall, me: string, onEnd: (reason: CallEndReason) => void) {
  const { peer, isIncoming, isVoiceOnly } = call;
  const [status, setStatus] = useState<CallStatus>(isIncoming ? "connecting" : "ringing");
  const [seconds, setSeconds] = useState(0);
  const [local, setLocal] = useState<MediaStream | null>(null);
  const [remote, setRemote] = useState<MediaStream | null>(null);
  const [mic, setMic] = useState(true);
  const [camera, setCamera] = useState(!isVoiceOnly);
  const [speaker, setSpeaker] = useState(!isVoiceOnly);
  const [front, setFront] = useState(true);
  const [remoteMedia, setRemoteMedia] = useState<MediaState>({ audio: true, video: !isVoiceOnly, screen: false });
  // A normal phone call took the line: Ember's call waits, muted, until it ends.
  const [onHold, setOnHold] = useState(false);
  const [sharing, setSharing] = useState(false);
  // Sharing needs Android's foreground-service permission, which APKs before the next one left
  // out (starting it there closed Ember). The button shows only where the permission is in.
  const [canShare, setCanShare] = useState(false);
  useEffect(() => {
    if (Platform.OS !== "android") return;
    PermissionsAndroid.check("android.permission.FOREGROUND_SERVICE" as never)
      .then(setCanShare)
      .catch(() => setCanShare(false));
  }, []);
  const screenTrack = useRef<MediaStreamTrack | null>(null);

  const pc = useRef<RTCPeerConnection | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const channel = useRef<RealtimeChannel | null>(null);
  const channelReady = useRef(false);
  const setupDone = useRef(false);
  const remoteReady = useRef(false);
  const offered = useRef(false);
  const answeredSent = useRef(false);
  const ended = useRef(false);
  const pendingIce = useRef<RTCIceCandidate[]>([]);
  const pendingSignals = useRef<SignalMessage[]>([]);
  const media = useRef<MediaState>({ audio: true, video: !isVoiceOnly, screen: false });
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const onEndRef = useRef(onEnd);
  onEndRef.current = onEnd;

  const send = useCallback(
    (body: SignalBody) => {
      if (!channelReady.current || !channel.current) return;
      channel.current.send({ type: "broadcast", event: "signal", payload: { ...body, from: me, to: peer.id } });
    },
    [me, peer.id]
  );

  const cleanup = useCallback(() => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
    // Released, not only stopped: releasing is what stops Android's screen sharing service.
    releaseTrack(screenTrack.current);
    screenTrack.current = null;
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current?.release();
    stream.current = null;
    pc.current?.close();
    pc.current = null;
    if (channel.current) supabase.removeChannel(channel.current);
    channel.current = null;
    channelReady.current = false;
    stopRingback();
    try {
      InCallManager.stop();
    } catch {
      /* fine */
    }
  }, []);

  const end = useCallback(
    (reason: CallEndReason = "hangup") => {
      if (ended.current) return;
      ended.current = true;
      cleanup();
      onEndRef.current(reason);
    },
    [cleanup]
  );

  const sendMediaState = useCallback(
    (patch: Partial<MediaState> = {}) => {
      media.current = { ...media.current, ...patch };
      send({ type: "media-state", payload: media.current });
    },
    [send]
  );

  const makeOffer = useCallback(async () => {
    const conn = pc.current;
    if (!conn || !channelReady.current || offered.current) return;
    offered.current = true;
    try {
      const offer = await conn.createOffer({});
      await conn.setLocalDescription(offer);
      send({ type: "offer", payload: offer });
    } catch {
      offered.current = false;
    }
  }, [send]);

  const flushIce = async (conn: RTCPeerConnection) => {
    for (const c of pendingIce.current) await conn.addIceCandidate(c).catch(() => {});
    pendingIce.current = [];
  };

  const process = useCallback(
    async (conn: RTCPeerConnection, m: SignalMessage) => {
      switch (m.type) {
        case "offer": {
          await conn.setRemoteDescription(new RTCSessionDescription(m.payload));
          await flushIce(conn);
          const answer = await conn.createAnswer();
          await conn.setLocalDescription(answer);
          send({ type: "answer", payload: answer });
          break;
        }
        case "answer":
          await conn.setRemoteDescription(new RTCSessionDescription(m.payload));
          await flushIce(conn);
          break;
        case "ice-candidate": {
          const c = new RTCIceCandidate(m.payload);
          if (conn.remoteDescription) await conn.addIceCandidate(c).catch(() => {});
          else pendingIce.current.push(c);
          break;
        }
        case "media-state":
          setRemoteMedia(m.payload);
          break;
      }
    },
    [send]
  );

  const onSignal = useCallback(
    async (m: SignalMessage) => {
      if (m.from !== peer.id || m.to !== me || ended.current) return;
      if (m.type === "ready") {
        remoteReady.current = true;
        setStatus((s) => (s === "ringing" ? "connecting" : s));
        if (!isIncoming && setupDone.current) await makeOffer();
        return;
      }
      if (!setupDone.current || !pc.current) {
        pendingSignals.current.push(m);
        return;
      }
      await process(pc.current, m).catch(() => {});
    },
    [peer.id, me, isIncoming, makeOffer, process]
  );
  const onSignalRef = useRef(onSignal);
  onSignalRef.current = onSignal;

  const setup = useCallback(async () => {
    if (setupDone.current || ended.current) return;
    if (!(await askPermissions(!isVoiceOnly))) return end("no-media");
    let s: MediaStream;
    try {
      s = await mediaDevices.getUserMedia({
        audio: true,
        video: isVoiceOnly ? false : { facingMode: "user", width: 1280, height: 720, frameRate: 30 },
      });
    } catch {
      try {
        s = await mediaDevices.getUserMedia({ audio: true, video: false });
        media.current.video = false;
        setCamera(false);
      } catch {
        return end("no-media");
      }
    }
    if (ended.current) {
      s.getTracks().forEach((t) => t.stop());
      return;
    }
    stream.current = s;
    setLocal(s);
    try {
      InCallManager.start({ media: isVoiceOnly ? "audio" : "video", auto: true });
      if (!isIncoming) startRingback();
      InCallManager.setKeepScreenOn(true);
      InCallManager.setForceSpeakerphoneOn(!isVoiceOnly);
    } catch {
      /* fine */
    }
    await loadIceServers();
    if (ended.current) return;
    const conn = new RTCPeerConnection({ iceServers: iceServers(), iceCandidatePoolSize: 10 });
    pc.current = conn;
    conn.addEventListener("icecandidate", (e) => {
      if (e.candidate) send({ type: "ice-candidate", payload: e.candidate.toJSON() });
    });
    conn.addEventListener("iceconnectionstatechange", () => {
      if (conn.iceConnectionState === "failed") conn.restartIce();
    });
    conn.addEventListener("track", (e) => {
      const st = e.streams?.[0];
      if (st) setRemote(st);
      else if (e.track) setRemote(new MediaStream([e.track]));
    });
    conn.addEventListener("connectionstatechange", () => {
      if (conn.connectionState === "connected") {
        setStatus("connected");
        stopRingback();
        // Their other phones and tabs stop ringing: the call was answered.
        if (!isIncoming && !answeredSent.current) {
          answeredSent.current = true;
          ring(peer.id, "call-answered", { from: me });
          pushRing(peer.id, "cancel");
        }
        timer.current ??= setInterval(() => setSeconds((x) => x + 1), 1000);
        sendMediaState();
      } else if (conn.connectionState === "disconnected") {
        setStatus("reconnecting");
      } else if (conn.connectionState === "failed") {
        end("failed");
      }
    });
    s.getTracks().forEach((t) => conn.addTrack(t, s));
    setupDone.current = true;
    send({ type: "ready", payload: {} });
    const queued = pendingSignals.current;
    pendingSignals.current = [];
    for (const m of queued) await process(conn, m).catch(() => {});
    if (!isIncoming && remoteReady.current) await makeOffer();
  }, [isVoiceOnly, isIncoming, end, send, process, makeOffer, sendMediaState]);
  const setupRef = useRef(setup);
  setupRef.current = setup;

  useEffect(() => {
    let alive = true;
    let ready: ReturnType<typeof setInterval>;
    freshChannel(callRoom(me, peer.id)).then((ch) => {
      if (!alive) return void supabase.removeChannel(ch);
      channel.current = ch;
      ch.on("broadcast", { event: "signal" }, ({ payload }) => onSignalRef.current(payload as SignalMessage)).subscribe((st) => {
        if (st === "SUBSCRIBED") {
          channelReady.current = true;
          setTimeout(() => setupRef.current(), 300);
        }
      });
    });
    // Re-send "ready" until connected, in case a broadcast was missed.
    ready = setInterval(() => {
      const conn = pc.current;
      if (!setupDone.current || !conn || conn.connectionState === "connected") return;
      send({ type: "ready", payload: {} });
      if (!isIncoming && remoteReady.current && !offered.current) makeOffer();
    }, 2000);
    // The other side stops ringing after 45 seconds.
    const timeout = setTimeout(() => {
      if (pc.current?.connectionState !== "connected") end(remoteReady.current || isIncoming ? "failed" : "no-answer");
    }, 50_000);
    return () => {
      alive = false;
      clearInterval(ready);
      clearTimeout(timeout);
      if (!ended.current) {
        ended.current = true;
        cleanup();
      }
    };
    // One channel per call.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggleMic = () => {
    const t = stream.current?.getAudioTracks()[0];
    if (!t) return;
    t.enabled = !t.enabled;
    setMic(t.enabled);
    sendMediaState({ audio: t.enabled });
  };
  const toggleCamera = () => {
    const t = stream.current?.getVideoTracks()[0];
    if (!t) return;
    t.enabled = !t.enabled;
    setCamera(t.enabled);
    sendMediaState({ video: t.enabled });
  };
  const flip = () => {
    const t = stream.current?.getVideoTracks()[0];
    if (!t) return;
    t._switchCamera();
    setFront((f) => !f);
  };
  const toggleSpeaker = () => {
    setSpeaker((on) => {
      try {
        InCallManager.setForceSpeakerphoneOn(!on);
      } catch {
        /* fine */
      }
      return !on;
    });
  };

  // On hold while a phone call has the line: the mic goes quiet, then comes back as it was.
  const micBeforeHold = useRef(true);
  useEffect(() => {
    const sub = nativeCalls.onAction(({ action }) => {
      const t = stream.current?.getAudioTracks()[0];
      if (action === "hold") {
        setOnHold((was) => {
          if (!was && t) {
            micBeforeHold.current = t.enabled;
            t.enabled = false;
            sendMediaState({ audio: false });
          }
          return true;
        });
      } else if (action === "unhold") {
        setOnHold((was) => {
          if (was && t) {
            t.enabled = micBeforeHold.current;
            sendMediaState({ audio: t.enabled });
          }
          return false;
        });
      }
    });
    return () => sub.remove();
  }, [sendMediaState]);

  // Screen sharing: your screen goes out instead of your camera, as on the web, until you stop
  // (here or from Android's own "sharing your screen" notice).
  const videoSender = () => pc.current?.getSenders().find((x) => x.track?.kind === "video" || x.track === null);
  const stopSharing = useCallback(async () => {
    const st = screenTrack.current;
    screenTrack.current = null;
    releaseTrack(st);
    setSharing(false);
    const cam = stream.current?.getVideoTracks()[0] ?? null;
    await videoSender()
      ?.replaceTrack(cam)
      .catch(() => {});
    sendMediaState({ screen: false, video: !!cam?.enabled });
  }, [sendMediaState]);
  const toggleScreen = async () => {
    if (sharing) return stopSharing();
    try {
      const display = await mediaDevices.getDisplayMedia({});
      const t = display.getVideoTracks()[0];
      if (!t) return;
      screenTrack.current = t as unknown as MediaStreamTrack;
      t.addEventListener("ended", () => {
        if (screenTrack.current === (t as unknown as MediaStreamTrack)) stopSharing();
      });
      await videoSender()?.replaceTrack(t);
      setSharing(true);
      sendMediaState({ screen: true, video: true });
    } catch {
      // They said no to Android's "start sharing" question.
    }
  };

  return {
    status,
    seconds,
    local,
    remote,
    remoteMedia,
    mic,
    camera,
    speaker,
    front,
    onHold,
    sharing,
    canShare,
    toggleMic,
    toggleCamera,
    flip,
    toggleSpeaker,
    toggleScreen,
    end,
  };
}
