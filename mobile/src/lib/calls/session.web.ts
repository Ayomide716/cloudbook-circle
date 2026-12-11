// The browser preview can't place native calls: it shows the call screen and hangs up after a moment.
import { useEffect } from "react";
import type { ActiveCall, CallEndReason } from "./CallProvider";
import type { CallStatus } from "./session";

export type { CallStatus };

export function useCallSession(call: ActiveCall, _me: string, onEnd: (reason: CallEndReason) => void) {
  useEffect(() => {
    const t = setTimeout(() => onEnd("no-answer"), 4000);
    return () => clearTimeout(t);
  }, [onEnd]);
  const noop = () => {};
  return {
    status: "ringing" as CallStatus,
    seconds: 0,
    local: null,
    remote: null,
    remoteMedia: { audio: true, video: !call.isVoiceOnly, screen: false },
    mic: true,
    camera: !call.isVoiceOnly,
    speaker: !call.isVoiceOnly,
    front: true,
    toggleMic: noop,
    toggleCamera: noop,
    flip: noop,
    toggleSpeaker: noop,
    end: (r: CallEndReason = "hangup") => onEnd(r),
  };
}
