import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Loader2, Palette, Send, Type, X } from "@/components/icons";
import DarkStatusBar from "@/components/DarkStatusBar";
import { haptic } from "@/lib/haptics";
import { cn } from "@/lib/utils";
import { TEXT_STORY_COLORS, TEXT_STORY_FONTS as FONTS, paintTextStory } from "@/lib/text-story";
import type { StoryAudience } from "@/lib/story-audience";
import AudiencePill from "./AudiencePill";

const MAX_CHARS = 700;

interface TextStoryComposerProps {
  /** Shows who sees it beside the send button when the close friends list exists. */
  closeFriends?: boolean;
  /** The one remembered choice, shared with the create sheet. */
  audience: StoryAudience;
  onAudienceChange: (next: StoryAudience) => void;
  onCancel: () => void;
  /** The finished story as a picture, and who sees it. */
  onSend: (file: File, audience: StoryAudience) => Promise<void> | void;
}

/**
 * A text story, as WhatsApp does it: a full-screen colour with your words big in the middle.
 * Tap the palette for the next colour and the T for the next font; the arrow shares it.
 */
const TextStoryComposer = ({ closeFriends, audience, onAudienceChange, onCancel, onSend }: TextStoryComposerProps) => {
  const [text, setText] = useState("");
  const [color, setColor] = useState(0);
  const [font, setFont] = useState(0);
  const [sending, setSending] = useState(false);
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const [size, setSize] = useState(40);

  useEffect(() => {
    const t = window.setTimeout(() => boxRef.current?.focus(), 60);
    return () => window.clearTimeout(t);
  }, []);

  // Short text is big; the longer it gets, the smaller it goes, so it always fits the screen.
  useLayoutEffect(() => {
    const n = text.length;
    setSize(n < 24 ? 40 : n < 60 ? 34 : n < 120 ? 28 : n < 240 ? 23 : 19);
    const el = boxRef.current;
    if (el) { el.style.height = "auto"; el.style.height = `${el.scrollHeight}px`; }
  }, [text, font]);

  const f = FONTS[font];
  const bg = TEXT_STORY_COLORS[color];

  const send = async () => {
    if (!text.trim() || sending) return;
    setSending(true);
    try {
      const file = await paintTextStory(text.trim(), bg, font);
      await onSend(file, audience);
    } finally {
      setSending(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[120] flex flex-col text-white transition-colors duration-300" style={{ background: bg }} role="dialog" aria-label="New text story">
      <DarkStatusBar />
      <div className="flex shrink-0 items-center justify-between px-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
        <button type="button" onClick={onCancel} className="press flex h-11 w-11 items-center justify-center rounded-full hover:bg-white/10" aria-label="Close">
          <X className="h-6 w-6" />
        </button>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => { setFont((i) => (i + 1) % FONTS.length); haptic(6); }}
            className="press flex h-11 w-11 items-center justify-center rounded-full hover:bg-white/10"
            aria-label={`Font: ${f.label}. Change font`}
          >
            <Type className="h-6 w-6" />
          </button>
          <button
            type="button"
            onClick={() => { setColor((i) => (i + 1) % TEXT_STORY_COLORS.length); haptic(6); }}
            className="press flex h-11 w-11 items-center justify-center rounded-full hover:bg-white/10"
            aria-label="Change colour"
          >
            <Palette className="h-6 w-6" />
          </button>
        </div>
      </div>

      {/* Tap anywhere on the colour to type. */}
      <div className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto px-8" onClick={() => boxRef.current?.focus()}>
        <textarea
          ref={boxRef}
          value={text}
          onChange={(e) => setText(e.target.value.slice(0, MAX_CHARS))}
          rows={1}
          placeholder="Type a status"
          aria-label="Story text"
          className="w-full resize-none overflow-hidden bg-transparent text-center leading-[1.2] outline-none placeholder:text-white/55"
          style={{ fontFamily: f.css, fontWeight: f.weight, fontStyle: f.style, fontSize: `${size}px` }}
        />
      </div>

      <div className="flex shrink-0 items-center justify-between gap-3 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-2">
        {closeFriends ? (
          <AudiencePill audience={audience} onChange={onAudienceChange} tone="glass" className="h-10 px-4 text-[14px]" />
        ) : <span />}
        <button
          type="button"
          onClick={() => void send()}
          disabled={!text.trim() || sending}
          className={cn("press flex h-14 w-14 items-center justify-center rounded-full bg-white text-[#22201C] shadow-lg transition-opacity", (!text.trim() || sending) && "opacity-40")}
          aria-label="Share story"
        >
          {sending ? <Loader2 className="h-6 w-6 animate-spin" /> : <Send className="h-6 w-6" />}
        </button>
      </div>
    </div>,
    document.body,
  );
};

export default TextStoryComposer;
