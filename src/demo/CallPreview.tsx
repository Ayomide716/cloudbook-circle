// Preview-only: shows the call screens on the design preview (?democall=incoming|voice|video).
import { createRoot } from "react-dom/client";
import { TooltipProvider } from "@/components/ui/tooltip";
import IncomingCallOverlay from "@/components/IncomingCallOverlay";
import VideoCall from "@/components/VideoCall";
import { ME, P, tables } from "./fixtures";

export function mountCallPreview() {
  const kind = new URLSearchParams(window.location.search).get("democall");
  if (!kind) return;
  // A silent microphone, so the call screen opens without asking for one.
  const silent = () => {
    const ctx = new AudioContext();
    return ctx.createMediaStreamDestination().stream;
  };
  try {
    Object.defineProperty(navigator, "mediaDevices", { value: { ...navigator.mediaDevices, getUserMedia: async () => silent(), enumerateDevices: async () => [] }, configurable: true });
  } catch { /* leave it */ }
  const avatar = (tables.profiles.find((p) => p.id === P(1))?.avatar_url as string) ?? null;
  const el = document.createElement("div");
  document.body.appendChild(el);
  createRoot(el).render(
    <TooltipProvider>
      {kind === "incoming"
        ? <IncomingCallOverlay callerName="Tunde Bakare" callerAvatar={avatar} isVoiceOnly onAccept={() => {}} onReject={() => {}} />
        : <VideoCall currentUserId={ME} remoteUserId={P(1)} remoteUserName="Tunde Bakare" remoteUserAvatar={avatar} isVoiceOnly={kind === "voice"} onEnd={() => {}} />}
    </TooltipProvider>
  );
}
