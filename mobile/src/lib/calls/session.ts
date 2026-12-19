/**
 * One call's media and connection, ported from the web app's VideoCall so the two speak the
 * same language on the same channel: "ready", then the caller's offer, the answer, ICE
 * candidates, and "media-state" when a mic or camera turns on or off.
 */
import type { RealtimeChannel } from "@supabase/supabase-js";
import { useCallback, useEffect, useRef, useState } from "react";
import { PermissionsAndroid, Platform } from "react-native";
import * as Network from "expo-network";
import InCallManager from "react-native-incall-manager";
import { onMobileData } from "@/lib/data-saver";
import { getPrefs } from "@/lib/prefs";
import { useAudioRoute } from "./audio-route";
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
  /** The answering phone lost the connection and asks the caller to find a new route. */
  | { type: "restart"; payload: Record<string, never> }
  | { type: "media-state"; payload: MediaState };
type SignalMessage = SignalBody & { from: string; to: string };

export type CallStatus = "ringing" | "connecting" | "connected" | "reconnecting";

export async function askPermissions(video: boolean) {
  if (Platform.OS !== "android") return true;
  const want = [PermissionsAndroid.PERMISSIONS.RECORD_AUDIO, ...(video ? [PermissionsAndroid.PERMISSIONS.CAMERA] : [])];
  const res = await PermissionsAndroid.requestMultiple(want);
  return res[PermissionsAndroid.PERMISSIONS.RECORD_AUDIO] === PermissionsAndroid.RESULTS.GRANTED;
}

/**
 * Video size and the most it sends: "Use less data on calls" sends 360p; on mobile data the
 * speed is capped; on Wi-Fi it's HD. WebRTC lowers it further by itself on a weak connection.
 */
function videoPlan() {
  if (getPrefs().callsLowData) return { constraints: { facingMode: "user", width: 640, height: 360, frameRate: 15 }, maxBitrate: 350_000 };
  if (onMobileData()) return { constraints: { facingMode: "user", width: 960, height: 540, frameRate: 24 }, maxBitrate: 800_000 };
  return { constraints: { facingMode: "user", width: 1280, height: 720, frameRate: 30 }, maxBitrate: 1_800_000 };
}

/** When the last call let go of the microphone and camera. */
let lastReleased = 0;

/** How long a dropped call keeps trying to reconnect before it ends, as on WhatsApp. */
const RECONNECT_MS = 30_000;

export function useCallSession(call: ActiveCall, me: string, onEnd: (reason: CallEndReason) => void) {
  const { peer, isIncoming, isVoiceOnly } = call;
  const [status, setStatus] = useState<CallStatus>(isIncoming ? "connecting" : "ringing");
  const [seconds, setSeconds] = useState(0);
  const [local, setLocal] = useState<MediaStream | null>(null);
  const [remote, setRemote] = useState<MediaStream | null>(null);
  const [mic, setMic] = useState(true);
  const [camera, setCamera] = useState(!isVoiceOnly);
  const [front, setFront] = useState(true);
  // Any video in the call, yours or theirs: a voice call can turn into a video call.
  const [video, setVideo] = useState(!isVoiceOnly);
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
  // Connected at least once (after that, a drop means reconnecting, not "no answer").
  const everConnected = useRef(false);
  const lastOffer = useRef(0);
  const lastRestart = useRef(0);
  const giveUp = useRef<ReturnType<typeof setTimeout> | null>(null);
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
    if (giveUp.current) clearTimeout(giveUp.current);
    giveUp.current = null;
    // Released, not only stopped: releasing is what stops Android's screen sharing service.
    releaseTrack(screenTrack.current);
    screenTrack.current = null;
    if (stream.current) lastReleased = Date.now();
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
      lastOffer.current = Date.now();
      send({ type: "offer", payload: offer });
    } catch {
      offered.current = false;
    }
  }, [send]);

  // The offer may have been lost on the way: send the same one again (at most every 2.5 seconds)
  // while the other phone is ready and no answer has come back.
  const resendOffer = useCallback(() => {
    const conn = pc.current;
    const offer = conn?.localDescription;
    if (!conn || !offer || offer.type !== "offer" || conn.signalingState !== "have-local-offer") return;
    if (Date.now() - lastOffer.current < 2500) return;
    lastOffer.current = Date.now();
    send({ type: "offer", payload: { type: offer.type, sdp: offer.sdp } });
  }, [send]);

  // A new offer during the call: to add video, or (iceRestart) to find a new route after a drop.
  const renegotiate = useCallback(
    async (iceRestart = false) => {
      const conn = pc.current;
      if (!conn || !channelReady.current || conn.signalingState !== "stable") return;
      try {
        const offer = await conn.createOffer(iceRestart ? { iceRestart: true } : {});
        await conn.setLocalDescription(offer);
        lastOffer.current = Date.now();
        send({ type: "offer", payload: offer });
      } catch {
        // Tried again on the next change.
      }
    },
    [send]
  );

  // Finding a new route after a drop. The caller makes the new offer; the answering phone asks
  // the caller to (so both don't offer at once).
  const restart = useCallback(() => {
    if (ended.current || !pc.current) return;
    if (Date.now() - lastRestart.current < 3000) return;
    lastRestart.current = Date.now();
    if (isIncoming) send({ type: "restart", payload: {} });
    else renegotiate(true);
  }, [isIncoming, renegotiate, send]);

  const flushIce = async (conn: RTCPeerConnection) => {
    for (const c of pendingIce.current) await conn.addIceCandidate(c).catch(() => {});
    pendingIce.current = [];
  };

  const process = useCallback(
    async (conn: RTCPeerConnection, m: SignalMessage) => {
      switch (m.type) {
        case "offer": {
          // The caller only takes an offer once the call is on (to add video). Before that it can
          // only be left over from a call the other phone dropped when you both called at once.
          if (!isIncoming && !everConnected.current) break;
          // The same offer again (our answer got lost): send the answer again.
          const mine = conn.localDescription;
          if (conn.remoteDescription?.sdp === m.payload.sdp && mine?.type === "answer") {
            send({ type: "answer", payload: { type: mine.type, sdp: mine.sdp } });
            break;
          }
          // Both phones offered at once (both turned on video): the caller's offer wins; the
          // answering phone drops its own and answers.
          if (conn.signalingState === "have-local-offer") {
            if (!isIncoming) break;
            await conn.setLocalDescription(new RTCSessionDescription({ type: "rollback", sdp: "" }));
          }
          await conn.setRemoteDescription(new RTCSessionDescription(m.payload));
          await flushIce(conn);
          const answer = await conn.createAnswer();
          await conn.setLocalDescription(answer);
          send({ type: "answer", payload: answer });
          break;
        }
        case "answer":
          if (conn.signalingState !== "have-local-offer") break;
          await conn.setRemoteDescription(new RTCSessionDescription(m.payload));
          await flushIce(conn);
          break;
        case "restart":
          if (!isIncoming) {
            lastRestart.current = 0;
            restart();
          }
          break;
        case "ice-candidate": {
          const c = new RTCIceCandidate(m.payload);
          if (conn.remoteDescription) await conn.addIceCandidate(c).catch(() => {});
          else pendingIce.current.push(c);
          break;
        }
        case "media-state":
          setRemoteMedia(m.payload);
          if (m.payload.video || m.payload.screen) setVideo(true);
          break;
      }
    },
    [send, isIncoming, restart]
  );

  const onSignal = useCallback(
    async (m: SignalMessage) => {
      if (m.from !== peer.id || m.to !== me || ended.current) return;
      if (m.type === "ready") {
        remoteReady.current = true;
        setStatus((s) => (s === "ringing" ? "connecting" : s));
        if (!isIncoming && setupDone.current) {
          if (offered.current) resendOffer();
          else await makeOffer();
        }
        return;
      }
      if (!setupDone.current || !pc.current) {
        pendingSignals.current.push(m);
        return;
      }
      await process(pc.current, m).catch(() => {});
    },
    [peer.id, me, isIncoming, makeOffer, resendOffer, process]
  );
  const onSignalRef = useRef(onSignal);
  onSignalRef.current = onSignal;

  // The most the video may use (see videoPlan); WebRTC goes lower by itself when it must.
  const capVideo = () => {
    const sender = pc.current?.getSenders().find((x) => x.track?.kind === "video");
    if (!sender) return;
    try {
      const params = sender.getParameters();
      if (!params.encodings?.length) return;
      params.encodings[0].maxBitrate = videoPlan().maxBitrate;
      sender.setParameters(params).catch(() => {});
    } catch {
      // Not supported here: the default.
    }
  };

  const setup = useCallback(async () => {
    if (setupDone.current || ended.current) return;
    if (!(await askPermissions(!isVoiceOnly))) return end("no-media");
    // The camera from a call that just ended needs a moment to be let go of (you both called at
    // once and one call took the other's place): wait for it rather than fight over it.
    const since = Date.now() - lastReleased;
    if (since < 900) await new Promise((r) => setTimeout(r, 900 - since));
    if (ended.current) return;
    let s: MediaStream;
    try {
      s = await mediaDevices.getUserMedia({
        audio: true,
        video: isVoiceOnly ? false : videoPlan().constraints,
      });
    } catch {
      try {
        s = await mediaDevices.getUserMedia({ audio: true, video: false });
        media.current.video = false;
        setCamera(false);
        setVideo(false);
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
    conn.addEventListener("track", (e) => {
      // A new stream object each time, so a video added mid-call shows.
      const st = e.streams?.[0];
      if (st) setRemote(new MediaStream(st.getTracks()));
      else if (e.track) {
        const track = e.track;
        setRemote((cur) => new MediaStream([...(cur?.getTracks() ?? []), track]));
      }
    });
    conn.addEventListener("connectionstatechange", () => {
      if (conn.connectionState === "connected") {
        everConnected.current = true;
        if (giveUp.current) clearTimeout(giveUp.current);
        giveUp.current = null;
        setStatus("connected");
        stopRingback();
        capVideo();
        // Their other phones and tabs stop ringing: the call was answered.
        if (!isIncoming && !answeredSent.current) {
          answeredSent.current = true;
          ring(peer.id, "call-answered", { from: me });
          pushRing(peer.id, "cancel");
        }
        timer.current ??= setInterval(() => setSeconds((x) => x + 1), 1000);
        sendMediaState();
      } else if (everConnected.current && (conn.connectionState === "disconnected" || conn.connectionState === "failed")) {
        // A drop (a network change, a tunnel): keep trying for 30 seconds before giving up.
        setStatus("reconnecting");
        giveUp.current ??= setTimeout(() => end("failed"), RECONNECT_MS);
        if (conn.connectionState === "failed") restart();
        else
          setTimeout(() => {
            if (pc.current === conn && conn.connectionState === "disconnected") restart();
          }, 2000);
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
      if (!setupDone.current || !conn || everConnected.current) return;
      send({ type: "ready", payload: {} });
      if (!isIncoming && remoteReady.current) {
        if (!offered.current) makeOffer();
        else if (!conn.remoteDescription) resendOffer();
      }
    }, 2000);
    // The other side stops ringing after 45 seconds. Only before the call first connects: a
    // drop after that has its own 30 seconds to reconnect.
    const timeout = setTimeout(() => {
      if (!everConnected.current) end(remoteReady.current || isIncoming ? "failed" : "no-answer");
    }, 50_000);
    // Wi-Fi to mobile data (or back) mid-call: find a new route straight away.
    let lastType: string | undefined;
    const net = Network.addNetworkStateListener((st) => {
      const type = String(st.type);
      if (lastType !== undefined && type !== lastType && everConnected.current && st.isConnected) setTimeout(() => restart(), 800);
      lastType = type;
    });
    return () => {
      alive = false;
      clearInterval(ready);
      clearTimeout(timeout);
      net.remove();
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
  // In a voice call the first tap turns it into a video call: the camera is added and the call
  // renegotiated; after that it turns the camera off and on.
  const adding = useRef(false);
  const toggleCamera = async () => {
    const t = stream.current?.getVideoTracks()[0];
    if (t) {
      t.enabled = !t.enabled;
      setCamera(t.enabled);
      sendMediaState({ video: t.enabled });
      return;
    }
    const conn = pc.current;
    const s = stream.current;
    if (!conn || !s || adding.current) return;
    adding.current = true;
    try {
      if (!(await askPermissions(true))) return;
      const cam = await mediaDevices.getUserMedia({ audio: false, video: videoPlan().constraints });
      const track = cam.getVideoTracks()[0];
      if (!track || ended.current) return cam.getTracks().forEach((x) => x.stop());
      s.addTrack(track);
      conn.addTrack(track, s);
      setLocal(new MediaStream(s.getTracks()));
      setCamera(true);
      setVideo(true);
      sendMediaState({ video: true });
      await renegotiate();
      capVideo();
    } catch {
      // No camera: the call stays a voice call.
    } finally {
      adding.current = false;
    }
  };
  const flip = () => {
    const t = stream.current?.getVideoTracks()[0];
    if (!t) return;
    t._switchCamera();
    setFront((f) => !f);
  };
  const audio = useAudioRoute(!!local, video);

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
    /** Video in the call, from either side (a voice call that turned into a video call too). */
    video,
    hasCamera: !!local?.getVideoTracks().length,
    speaker: audio.route === "SPEAKER_PHONE",
    audio,
    front,
    onHold,
    sharing,
    canShare,
    toggleMic,
    toggleCamera,
    flip,
    toggleSpeaker: audio.toggle,
    toggleScreen,
    end,
  };
}
