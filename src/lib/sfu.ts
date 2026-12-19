/**
 * Group calls through Cloudflare's SFU, shared by the website and the phone app.
 *
 * Each person has one connection to Cloudflare. They send their microphone and camera up once
 * ("push"), and pull the sound and video of everyone else in the call. Who is in the call, and
 * the session and track names to pull, travel through Supabase Realtime presence. The `sfu`
 * edge function holds Cloudflare's secret and passes the requests on.
 *
 * Works with the browser's RTCPeerConnection and react-native-webrtc's, which is passed in.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */
type Description = { type: "offer" | "answer"; sdp: string };
type Track = { kind: string; id: string; enabled: boolean; stop: () => void };
type Transceiver = {
  mid: string | null;
  sender: { replaceTrack: (t: any) => Promise<void> };
  receiver: { track: Track };
};
type Peer = {
  addTransceiver: (
    track: any,
    init: { direction: "sendonly" | "recvonly" },
  ) => Transceiver;
  getTransceivers: () => Transceiver[];
  createOffer: () => Promise<any>;
  createAnswer: () => Promise<any>;
  setLocalDescription: (d: any) => Promise<void>;
  setRemoteDescription: (d: any) => Promise<void>;
  addEventListener: (type: string, fn: (e: any) => void) => void;
  close: () => void;
  getStats?: () => Promise<any>;
  connectionState?: string;
  iceConnectionState?: string;
  localDescription: { type: string; sdp: string } | null;
};

/** What each person shares about their call through presence. */
export type SfuPublished = {
  sessionId: string;
  audio?: string;
  video?: string;
};

export type SfuRequest = (body: Record<string, unknown>) => Promise<any>;

type Options = {
  request: SfuRequest;
  createPeer: (config: {
    iceServers: unknown[];
    bundlePolicy: "max-bundle";
  }) => Peer;
  iceServers?: unknown[];
  /** A pulled track arrived: its owner's session and the track. */
  onTrack: (sessionId: string, trackName: string, track: Track) => void;
  /** The connection to Cloudflare dropped for good. */
  onFailed?: () => void;
};

const STUN = { urls: "stun:stun.cloudflare.com:3478" };

/** Whether the sfu function has its Cloudflare keys (group calls fall back to direct ones if not). */
export async function sfuReady(request: SfuRequest) {
  try {
    const res = await request({ action: "status" });
    return !!res?.ready;
  } catch {
    return false;
  }
}

export class SfuCall {
  private pc: Peer | null = null;
  private sessionId = "";
  private key = "";
  private queue: Promise<unknown> = Promise.resolve();
  /** mid → whose track it is, for pulled tracks. */
  private pulled = new Map<string, { sessionId: string; trackName: string }>();
  /** "session/track" → mid, so a track is pulled once and can be closed. */
  private pulledByName = new Map<string, string>();
  private senders: Partial<Record<"audio" | "video", Transceiver>> = {};
  closed = false;

  constructor(private opts: Options) {}

  /** One change at a time: Cloudflare wants each offer and answer finished before the next. */
  private serial<T>(run: () => Promise<T>): Promise<T> {
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => {});
    return next;
  }

  private async call(action: string, body?: unknown) {
    const res = await this.opts.request({
      action,
      sessionId: this.sessionId,
      key: this.key,
      body,
    });
    if (res?.errorCode) throw new Error(res.errorDescription || res.errorCode);
    return res;
  }

  async start() {
    const made = await this.opts.request({ action: "new" });
    if (!made?.sessionId)
      throw new Error(made?.error || "Couldn't start the call.");
    this.sessionId = made.sessionId;
    this.key = made.key;
    const pc = this.opts.createPeer({
      iceServers: [STUN, ...(this.opts.iceServers ?? [])],
      bundlePolicy: "max-bundle",
    });
    this.pc = pc;
    pc.addEventListener("track", (e: any) => {
      const mid: string | null = e.transceiver?.mid ?? null;
      const who = mid ? this.pulled.get(mid) : undefined;
      if (who && e.track)
        this.opts.onTrack(who.sessionId, who.trackName, e.track);
    });
    pc.addEventListener("connectionstatechange", () => {
      if (pc.connectionState === "failed" && !this.closed)
        this.opts.onFailed?.();
    });
    return this.sessionId;
  }

  /** Sends this phone's microphone and camera up. Returns the names others pull them by. */
  publish(tracks: {
    audio?: Track | null;
    video?: Track | null;
  }): Promise<SfuPublished> {
    return this.serial(async () => {
      const pc = this.pc!;
      const list: { location: "local"; mid: string; trackName: string }[] = [];
      const names: SfuPublished = { sessionId: this.sessionId };
      for (const kind of ["audio", "video"] as const) {
        const track = tracks[kind];
        if (!track) continue;
        this.senders[kind] = pc.addTransceiver(track, {
          direction: "sendonly",
        });
      }
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      for (const kind of ["audio", "video"] as const) {
        const t = this.senders[kind];
        if (!t?.mid || !tracks[kind]) continue;
        const trackName = `${kind}-${Math.random().toString(36).slice(2, 10)}`;
        names[kind] = trackName;
        list.push({ location: "local", mid: t.mid, trackName });
      }
      const res = await this.call("tracks", {
        sessionDescription: { type: "offer", sdp: pc.localDescription!.sdp },
        tracks: list,
      });
      await pc.setRemoteDescription(res.sessionDescription as Description);
      return names;
    });
  }

  /** Swaps what a sent track carries (the camera for the screen, or front for back camera). */
  async replace(kind: "audio" | "video", track: Track | null) {
    await this.senders[kind]?.sender.replaceTrack(track);
  }

  /** Pulls someone's sound and video. Tracks already pulled are skipped. */
  pull(person: SfuPublished): Promise<void> {
    return this.serial(async () => {
      const pc = this.pc;
      if (!pc || this.closed) return;
      const wanted = [person.audio, person.video]
        .filter(
          (n): n is string =>
            !!n && !this.pulledByName.has(`${person.sessionId}/${n}`),
        )
        .map((trackName) => ({
          location: "remote" as const,
          sessionId: person.sessionId,
          trackName,
        }));
      if (!wanted.length) return;
      const res = await this.call("tracks", { tracks: wanted });
      for (const t of res.tracks ?? []) {
        if (t.errorCode || !t.mid) continue;
        this.pulled.set(String(t.mid), {
          sessionId: person.sessionId,
          trackName: t.trackName,
        });
        this.pulledByName.set(
          `${person.sessionId}/${t.trackName}`,
          String(t.mid),
        );
      }
      if (res.requiresImmediateRenegotiation && res.sessionDescription) {
        await pc.setRemoteDescription(res.sessionDescription as Description);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        await this.call("renegotiate", {
          sessionDescription: { type: "answer", sdp: pc.localDescription!.sdp },
        });
      }
    });
  }

  /**
   * How loud each person is right now (0 to 1), by their session, and "self" for you: for
   * showing who's talking. Empty where the stats aren't available.
   */
  async levels(): Promise<Map<string, number>> {
    const out = new Map<string, number>();
    const pc = this.pc;
    if (!pc?.getStats || this.closed) return out;
    try {
      const report = await pc.getStats();
      const each = (fn: (r: any) => void) =>
        typeof report.forEach === "function"
          ? report.forEach(fn)
          : Object.values(report).forEach(fn);
      each((r: any) => {
        const level = typeof r?.audioLevel === "number" ? r.audioLevel : null;
        if (level === null) return;
        if (r.type === "inbound-rtp" && r.mid != null) {
          const who = this.pulled.get(String(r.mid));
          if (who)
            out.set(
              who.sessionId,
              Math.max(out.get(who.sessionId) ?? 0, level),
            );
        } else if (r.type === "media-source" && r.kind === "audio") {
          out.set("self", level);
        }
      });
    } catch {
      // No stats: nobody shows as talking.
    }
    return out;
  }

  /** Stops pulling someone who left. */
  drop(sessionId: string): Promise<void> {
    return this.serial(async () => {
      const mids: { mid: string }[] = [];
      for (const [name, mid] of this.pulledByName) {
        if (!name.startsWith(`${sessionId}/`)) continue;
        mids.push({ mid });
        this.pulledByName.delete(name);
        this.pulled.delete(mid);
      }
      if (mids.length && !this.closed)
        await this.call("close", { tracks: mids, force: true }).catch(() => {});
    });
  }

  close() {
    this.closed = true;
    try {
      this.pc?.close();
    } catch {
      // Already closed.
    }
    this.pc = null;
  }
}
