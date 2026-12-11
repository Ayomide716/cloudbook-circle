import { useEffect, useRef, useState, type ComponentType, type ReactNode } from "react";
import { m as motion, useScroll, useTransform } from "framer-motion";
import { ArrowLeft, ChevronRight, Play } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { STICKER_PREFIX } from "@/lib/stickers";
import { cn } from "@/lib/utils";

/**
 * The pieces of a chat's info page (a person's or a group's), so both read as one design:
 * a big photo and name, a row of quick actions, then grouped cards of rows.
 */

const SPRING = { type: "spring", stiffness: 420, damping: 40, mass: 0.9 } as const;

type Icon = ComponentType<{ className?: string }>;

/**
 * The page itself: slides in from the right over the chat. Its small title fades into the
 * header once the big name has scrolled away. Escape goes back.
 */
export function InfoShell({ title, onClose, headerRight, children, label }: {
  title: string;
  onClose: () => void;
  headerRight?: ReactNode;
  children: ReactNode;
  label: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const { scrollY } = useScroll({ container: ref });
  const titleOpacity = useTransform(scrollY, [150, 200], [0, 1]);
  const titleY = useTransform(scrollY, [150, 200], [6, 0]);
  const rule = useTransform(scrollY, [0, 40], [0, 1]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <motion.div
      ref={ref}
      role="dialog"
      aria-label={label}
      className="absolute inset-0 z-20 flex flex-col overflow-y-auto overscroll-contain bg-background pb-[max(1.5rem,env(safe-area-inset-bottom))]"
      initial={{ x: "100%", boxShadow: "-24px 0 48px -24px rgb(0 0 0 / 0)" }}
      animate={{ x: 0, boxShadow: "-24px 0 48px -24px rgb(0 0 0 / 0.25)" }}
      exit={{ x: "100%", boxShadow: "-24px 0 48px -24px rgb(0 0 0 / 0)" }}
      transition={SPRING}
    >
      <div className="sticky top-0 z-10 flex items-center gap-1 bg-background/85 px-1.5 pb-1 pt-[max(0.375rem,env(safe-area-inset-top))] backdrop-blur-xl">
        <Button variant="ghost" size="icon" className="h-10 w-10 rounded-full [&_svg]:size-6" aria-label="Back to the chat" onClick={onClose}>
          <ArrowLeft />
        </Button>
        <motion.p style={{ opacity: titleOpacity, y: titleY }} className="min-w-0 flex-1 truncate text-center font-semibold" aria-hidden="true">
          {title}
        </motion.p>
        <div className="flex min-w-10 justify-end">{headerRight}</div>
        <motion.span style={{ opacity: rule }} className="absolute inset-x-0 bottom-0 h-px bg-border" aria-hidden="true" />
      </div>
      {children}
    </motion.div>
  );
}

/** The big photo, the name in the serif face, and a line under it. */
export function InfoHero({ photo, title, subtitle, after }: { photo: ReactNode; title: ReactNode; subtitle?: ReactNode; after?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 pb-2 pt-1 text-center">
      <motion.div
        initial={{ scale: 0.86, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ ...SPRING, delay: 0.06 }}
        className="rounded-full p-1 ring-1 ring-border shadow-[0_18px_40px_-22px_rgb(0_0_0/0.45)]"
      >
        {photo}
      </motion.div>
      <motion.div
        initial={{ y: 10, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.4, delay: 0.12, ease: [0.22, 1, 0.36, 1] }}
        className="mt-4 flex max-w-full flex-col items-center"
      >
        <div className="flex max-w-full items-center gap-1">{title}</div>
        {subtitle && <div className="mt-1 text-[15px] text-muted-foreground">{subtitle}</div>}
        {after}
      </motion.div>
    </div>
  );
}

/** A row of square buttons under the name (Voice, Video, Search…), arriving one after another. */
export function InfoActions({ items }: { items: { icon: Icon; label: string; onClick: () => void }[] }) {
  return (
    <div className="grid gap-2 px-4 pb-1 pt-4" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
      {items.map(({ icon: Icon, label, onClick }, i) => (
        <motion.button
          key={label}
          type="button"
          onClick={onClick}
          initial={{ y: 12, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ duration: 0.38, delay: 0.16 + i * 0.045, ease: [0.22, 1, 0.36, 1] }}
          whileTap={{ scale: 0.95 }}
          className="flex flex-col items-center gap-1.5 rounded-2xl border border-border bg-card py-3 text-[13px] font-medium shadow-[0_1px_2px_rgb(0_0_0/0.04)] transition-colors hover:bg-secondary"
        >
          <Icon className="h-[22px] w-[22px] text-primary" />
          {label}
        </motion.button>
      ))}
    </div>
  );
}

/** A rounded card of rows, with an optional small heading above it. */
export function InfoSection({ title, children, delay = 0, className }: { title?: ReactNode; children: ReactNode; delay?: number; className?: string }) {
  return (
    <motion.section
      initial={{ y: 14, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      transition={{ duration: 0.42, delay: 0.22 + delay, ease: [0.22, 1, 0.36, 1] }}
      className={cn("px-4 pt-5", className)}
    >
      {title && <h3 className="px-1 pb-2 text-[13px] font-semibold text-muted-foreground">{title}</h3>}
      <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">{children}</div>
    </motion.section>
  );
}

/** One line in a card: a small icon tile, the words, and a chevron or a control on the right. */
export function InfoRow({ icon: Icon, label, hint, onClick, right, danger, as = "button" }: {
  icon: Icon;
  label: ReactNode;
  hint?: ReactNode;
  onClick?: () => void;
  right?: ReactNode;
  danger?: boolean;
  as?: "button" | "label";
}) {
  const body = (
    <>
      <span className={cn("flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-[10px]", danger ? "bg-destructive/10 text-destructive" : "bg-secondary text-foreground/70")}>
        <Icon className="h-[18px] w-[18px]" />
      </span>
      <span className="min-w-0 flex-1">
        <span className={cn("block truncate text-[15px] font-medium", danger && "text-destructive")}>{label}</span>
        {hint && <span className="block truncate text-xs text-muted-foreground">{hint}</span>}
      </span>
      {right ?? (onClick && !danger ? <ChevronRight className="h-5 w-5 flex-shrink-0 text-muted-foreground/70" /> : null)}
    </>
  );
  const cls = "flex w-full items-center gap-3 px-3.5 py-3 text-left transition-colors active:bg-secondary/80 hover:bg-secondary/60";
  return as === "label"
    ? <label className={cn(cls, "cursor-pointer")}>{body}</label>
    : <button type="button" onClick={onClick} className={cls}>{body}</button>;
}

type MediaScope = { kind: "dm"; me: string; other: string } | { kind: "group"; groupId: string };
type Thumb = { id: string; url: string; video: boolean };
const isVideoUrl = (url: string) => /\.(mp4|mov|webm)(\?|$)/i.test(url);

/**
 * The chat's latest photos and videos in a strip, as on WhatsApp's contact page, with the count.
 * Tap it to open the full gallery. Shows nothing when the chat has none.
 */
export function MediaStrip({ scope, onOpen }: { scope: MediaScope; onOpen: () => void }) {
  const [thumbs, setThumbs] = useState<Thumb[] | null>(null);
  const key = scope.kind === "dm" ? `${scope.me}:${scope.other}` : scope.groupId;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const query = scope.kind === "dm"
        ? supabase.from("messages").select("id, content, image_url").not("image_url", "is", null)
            .or(`and(sender_id.eq.${scope.me},receiver_id.eq.${scope.other}),and(sender_id.eq.${scope.other},receiver_id.eq.${scope.me})`)
            .is("deleted_at", null)
        : supabase.from("group_messages").select("id, content, image_url").eq("group_id", scope.groupId).not("image_url", "is", null);
      const { data } = await query.order("created_at", { ascending: false }).limit(60);
      if (cancelled) return;
      const rows = (data ?? []) as { id: string; content: string; image_url: string | null }[];
      setThumbs(rows
        .filter((r) => r.image_url && !r.content?.startsWith("🎤") && !r.content?.startsWith(STICKER_PREFIX))
        .map((r) => ({ id: r.id, url: r.image_url as string, video: isVideoUrl(r.image_url as string) })));
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  if (!thumbs?.length) return null;
  return (
    <button type="button" onClick={onOpen} className="block w-full px-3.5 pb-3.5 pt-1 text-left" aria-label={`See all ${thumbs.length} photos and videos`}>
      <span className="flex gap-1.5 overflow-hidden">
        {thumbs.slice(0, 4).map((t, i) => (
          <motion.span
            key={t.id}
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.3, delay: 0.3 + i * 0.04 }}
            className="relative aspect-square flex-1 overflow-hidden rounded-xl bg-secondary"
          >
            {t.video
              ? <video src={t.url} muted playsInline preload="metadata" className="h-full w-full object-cover" />
              : <img src={t.url} alt="" loading="lazy" className="h-full w-full object-cover" />}
            {t.video && <Play className="absolute bottom-1.5 left-1.5 h-3.5 w-3.5 fill-white text-white drop-shadow" />}
            {i === 3 && thumbs.length > 4 && (
              <span className="absolute inset-0 flex items-center justify-center bg-black/45 text-sm font-semibold text-white">+{thumbs.length - 4}</span>
            )}
          </motion.span>
        ))}
      </span>
    </button>
  );
}
