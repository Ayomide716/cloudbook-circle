import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle, fullScreenOnPhones } from "@/components/ui/dialog";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import ImageUpload from "@/components/ImageUpload";
import PeopleYouMayKnow from "@/components/feed/PeopleYouMayKnow";
import { GroupsRow } from "@/components/feed/FeedRows";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import { AnimatePresence, m as motion } from "framer-motion";
import { Camera, MessageCircle, Users, type IconProps } from "@/components/icons";
import { GROUP_CATEGORIES } from "@/lib/group-categories";

/** What they picked as interests (kept on this phone; it orders group suggestions). */
const interestsKey = (userId: string) => `ember:interests:${userId}`;

/** The three calm screens before setup: what Ember is for. */
const INTRO: { icon: React.ComponentType<IconProps>; title: string; text: string }[] = [
  { icon: Users, title: "Your people, closer", text: "Ember is for the people you actually know: family, friends, church, school and the street you live on." },
  { icon: Camera, title: "Share the everyday", text: "Posts, photos, reels and stories, shared with friends at your own pace." },
  { icon: MessageCircle, title: "Talk the way you like", text: "Message one friend, or keep up with a whole group, all in one calm place." },
];

const doneKey = (userId: string) => `ember:welcome-done:${userId}`;
/** Only for new accounts: someone who's been here a week has found their way around. */
const NEW_FOR_MS = 7 * 24 * 60 * 60 * 1000;

interface Me { id: string; full_name: string | null; avatar_url: string | null; created_at?: string | null }

/**
 * A short welcome for new accounts, once: three calm screens on what Ember is for, then a
 * profile photo, interests (groups about them come first) and friends to add.
 * Every step can be skipped; closing it at any point means it doesn't come back.
 */
const WelcomeFlow = ({ me }: { me: Me }) => {
  const [open, setOpen] = useState(false);
  // Negative steps are the intro screens (-3, -2, -1); 0 and up are the setup steps.
  const [step, setStep] = useState(-INTRO.length);
  const [dir, setDir] = useState(1);
  const [avatar, setAvatar] = useState(me.avatar_url);
  const [interests, setInterests] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem(interestsKey(me.id)) ?? "[]"); } catch { return []; }
  });
  const toggleInterest = (value: string) => {
    setInterests((list) => {
      const next = list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
      try { localStorage.setItem(interestsKey(me.id), JSON.stringify(next)); } catch { /* only orders suggestions */ }
      return next;
    });
  };

  useEffect(() => {
    // ?welcome in the address shows it again, to look it over (it changes nothing else).
    if (new URLSearchParams(window.location.search).has("welcome")) { setOpen(true); return; }
    if (import.meta.env.VITE_E2E === "true") return;
    try { if (localStorage.getItem(doneKey(me.id))) return; } catch { return; }
    const created = me.created_at ? Date.parse(me.created_at) : NaN;
    if (Number.isFinite(created) && Date.now() - created < NEW_FOR_MS) setOpen(true);
  }, [me.id, me.created_at]);

  const finish = () => {
    try { localStorage.setItem(doneKey(me.id), "1"); } catch { /* shows again next time */ }
    setOpen(false);
  };
  const first = me.full_name?.split(" ")[0];
  const steps = [
    {
      title: first ? `Welcome to Ember, ${first}` : "Welcome to Ember",
      text: "Add a profile photo so friends know it's you.",
      body: (
        <div className="flex flex-col items-center gap-4 py-4">
          <div className="relative">
            <Avatar className="h-32 w-32 ring-4 ring-background shadow-[0_18px_40px_-12px_hsl(var(--foreground)/0.35)]">
              <AvatarImage src={avatar || undefined} alt="" className="object-cover" />
              <AvatarFallback className="bg-secondary font-display text-5xl font-medium text-muted-foreground">{me.full_name?.[0]?.toUpperCase() || "?"}</AvatarFallback>
            </Avatar>
            <div className="absolute bottom-1 right-1">
              <ImageUpload
                bucket="avatars"
                userId={me.id}
                variant="avatar"
                onUploadComplete={async (url) => {
                  setAvatar(url);
                  await supabase.from("profiles").update({ avatar_url: url }).eq("id", me.id);
                }}
              />
            </div>
          </div>
          {avatar && <motion.p initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="font-display text-lg italic text-primary">Looking good.</motion.p>}
        </div>
      ),
    },
    {
      title: "What are you into?",
      text: "Pick a few. Groups about them come first.",
      body: (
        <div className="space-y-5">
          <div className="flex flex-wrap justify-center gap-2 pt-2">
            {GROUP_CATEGORIES.filter((c) => c.value !== "other").map((c) => {
              const on = interests.includes(c.value);
              return (
                <motion.button
                  key={c.value}
                  type="button"
                  whileTap={{ scale: 0.94 }}
                  aria-pressed={on}
                  onClick={() => toggleInterest(c.value)}
                  className={cn("h-10 rounded-full border px-4 text-[14px] font-medium transition-colors", on ? "border-foreground bg-foreground text-background" : "border-border bg-card text-foreground")}
                >
                  {c.label}
                </motion.button>
              );
            })}
          </div>
          <div className="-mx-4 sm:mx-0"><GroupsRow currentUserId={me.id} prefer={interests} /></div>
        </div>
      ),
    },
    { title: "Find your friends", text: "Add a few people you know: their posts fill your feed.", body: <div className="-mx-4 sm:mx-0"><PeopleYouMayKnow currentUserId={me.id} /></div> },
  ];
  const intro = step < 0 ? INTRO[step + INTRO.length] : null;
  const last = step === steps.length - 1;
  const s = steps[Math.max(0, step)];
  const go = (to: number) => { setDir(to > step ? 1 : -1); setStep(to); };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) finish(); }}>
      <DialogContent hideHandle className={`overflow-hidden sm:max-w-lg ${fullScreenOnPhones} max-sm:flex max-sm:flex-col`}>
        {/* A warm glow behind the top of the sheet, like the sign-in screens. */}
        <div className="auth-glow pointer-events-none absolute -top-48 left-1/2 h-[420px] w-[560px] -translate-x-1/2 rounded-full bg-[radial-gradient(closest-side,hsl(var(--primary)/0.14),transparent)] blur-2xl" aria-hidden="true" />
        <div className="relative flex items-center justify-between pt-1">
          <button
            type="button"
            onClick={() => go(step - 1)}
            className={cn("press -ml-2 rounded-full px-3 py-1.5 text-sm font-medium text-muted-foreground transition-opacity", step === -INTRO.length && "pointer-events-none opacity-0")}
            aria-hidden={step === -INTRO.length}
            tabIndex={step === -INTRO.length ? -1 : 0}
          >
            Back
          </button>
          {intro ? (
            <div className="flex gap-1.5" aria-label={`${step + INTRO.length + 1} of ${INTRO.length}`}>
              {INTRO.map((_, i) => (
                <span key={i} className={cn("h-1.5 rounded-full transition-all duration-500 ease-[cubic-bezier(0.32,0.72,0,1)]", i === step + INTRO.length ? "w-5 bg-foreground" : "w-1.5 bg-muted-foreground/30")} />
              ))}
            </div>
          ) : (
          <div className="flex h-1 w-24 gap-1" aria-label={`Step ${step + 1} of ${steps.length}`} role="progressbar" aria-valuemin={1} aria-valuemax={steps.length} aria-valuenow={step + 1}>
            {steps.map((_, i) => (
              <span key={i} className="relative flex-1 overflow-hidden rounded-full bg-muted-foreground/20">
                <span className={cn("absolute inset-0 origin-left rounded-full bg-primary transition-transform duration-500 ease-[cubic-bezier(0.32,0.72,0,1)]", i <= step ? "scale-x-100" : "scale-x-0")} />
              </span>
            ))}
          </div>
          )}
          {/* The sheet's own close button sits here. */}
          <span className="w-12" aria-hidden="true" />
        </div>
        <AnimatePresence mode="wait" initial={false} custom={dir}>
          <motion.div
            key={step}
            custom={dir}
            initial={{ opacity: 0, x: dir * 28 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: dir * -28 }}
            transition={{ duration: 0.32, ease: [0.32, 0.72, 0, 1] }}
            // The intro screens swipe, like a phone's own setup.
            drag={intro ? "x" : false}
            dragConstraints={{ left: 0, right: 0 }}
            dragElastic={0.25}
            onDragEnd={(_, info) => {
              if (info.offset.x < -60) go(step + 1);
              else if (info.offset.x > 60 && step > -INTRO.length) go(step - 1);
            }}
            className="relative flex min-h-0 flex-1 flex-col"
          >
            {intro ? (
              <div className="flex flex-1 flex-col items-center justify-center pb-6 pt-10 text-center">
                <motion.div
                  initial={{ scale: 0.86, opacity: 0, rotate: dir * -4 }}
                  animate={{ scale: 1, opacity: 1, rotate: 0 }}
                  transition={{ type: "spring", stiffness: 260, damping: 22, delay: 0.05 }}
                  className="mb-9 flex h-28 w-28 items-center justify-center rounded-[36px] bg-primary text-primary-foreground shadow-[0_24px_48px_-20px_hsl(var(--primary)/0.7)]"
                >
                  <intro.icon className="h-12 w-12" />
                </motion.div>
                <DialogTitle className="text-[32px] leading-tight">{intro.title}</DialogTitle>
                <DialogDescription className="mx-auto mt-3 max-w-[19rem] text-[16px] leading-relaxed">{intro.text}</DialogDescription>
              </div>
            ) : (
              <>
                <div className="pt-4 text-center">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-primary">Step {step + 1} of {steps.length}</p>
                  <DialogTitle className="mt-2 text-[28px] leading-tight">{s.title}</DialogTitle>
                  <DialogDescription className="mx-auto mt-2 max-w-xs text-[15px] leading-relaxed">{s.text}</DialogDescription>
                </div>
                <div className="mt-2">{s.body}</div>
              </>
            )}
          </motion.div>
        </AnimatePresence>
        <div className="relative mt-auto flex flex-col gap-1 pb-[env(safe-area-inset-bottom)] pt-2">
          <Button className="h-12 w-full rounded-full text-[15px]" onClick={() => (last ? finish() : go(step + 1))}>
            {last ? "Start exploring" : step === -1 ? "Set up my profile" : "Continue"}
          </Button>
          {intro ? (
            <Button variant="ghost" className="h-11 w-full rounded-full text-muted-foreground" onClick={() => go(0)}>Skip the intro</Button>
          ) : !last && (
            <Button variant="ghost" className="h-11 w-full rounded-full text-muted-foreground" onClick={() => go(step + 1)}>Skip for now</Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default WelcomeFlow;
