import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle, fullScreenOnPhones } from "@/components/ui/dialog";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import ImageUpload from "@/components/ImageUpload";
import PeopleYouMayKnow from "@/components/feed/PeopleYouMayKnow";
import { GroupsRow } from "@/components/feed/FeedRows";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import { AnimatePresence, m as motion } from "framer-motion";

const doneKey = (userId: string) => `ember:welcome-done:${userId}`;
/** Only for new accounts: someone who's been here a week has found their way around. */
const NEW_FOR_MS = 7 * 24 * 60 * 60 * 1000;

interface Me { id: string; full_name: string | null; avatar_url: string | null; created_at?: string | null }

/**
 * A short welcome for new accounts, once: a profile photo, people to add, groups to join.
 * Every step can be skipped; closing it at any point means it doesn't come back.
 */
const WelcomeFlow = ({ me }: { me: Me }) => {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState(1);
  const [avatar, setAvatar] = useState(me.avatar_url);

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
    { title: "Find your people", text: "Add a few friends: their posts fill your feed.", body: <div className="-mx-4 sm:mx-0"><PeopleYouMayKnow currentUserId={me.id} /></div> },
    { title: "Join a group", text: "Your church, estate, old school, or something you love.", body: <div className="-mx-4 sm:mx-0"><GroupsRow currentUserId={me.id} /></div> },
  ];
  const last = step === steps.length - 1;
  const s = steps[step];
  const go = (to: number) => { setDir(to > step ? 1 : -1); setStep(to); };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) finish(); }}>
      <DialogContent hideHandle className={`overflow-hidden sm:max-w-lg ${fullScreenOnPhones}`}>
        {/* A warm glow behind the top of the sheet, like the sign-in screens. */}
        <div className="auth-glow pointer-events-none absolute -top-48 left-1/2 h-[420px] w-[560px] -translate-x-1/2 rounded-full bg-[radial-gradient(closest-side,hsl(var(--primary)/0.14),transparent)] blur-2xl" aria-hidden="true" />
        <div className="relative flex items-center justify-between pt-1">
          <button
            type="button"
            onClick={() => go(step - 1)}
            className={cn("press -ml-2 rounded-full px-3 py-1.5 text-sm font-medium text-muted-foreground transition-opacity", step === 0 && "pointer-events-none opacity-0")}
            aria-hidden={step === 0}
            tabIndex={step === 0 ? -1 : 0}
          >
            Back
          </button>
          <div className="flex h-1 w-24 gap-1" aria-label={`Step ${step + 1} of ${steps.length}`} role="progressbar" aria-valuemin={1} aria-valuemax={steps.length} aria-valuenow={step + 1}>
            {steps.map((_, i) => (
              <span key={i} className="relative flex-1 overflow-hidden rounded-full bg-muted-foreground/20">
                <span className={cn("absolute inset-0 origin-left rounded-full bg-primary transition-transform duration-500 ease-[cubic-bezier(0.32,0.72,0,1)]", i <= step ? "scale-x-100" : "scale-x-0")} />
              </span>
            ))}
          </div>
          <button type="button" onClick={finish} className="press -mr-2 rounded-full px-3 py-1.5 text-sm font-medium text-muted-foreground">
            Close
          </button>
        </div>
        <AnimatePresence mode="wait" initial={false} custom={dir}>
          <motion.div
            key={step}
            custom={dir}
            initial={{ opacity: 0, x: dir * 28 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: dir * -28 }}
            transition={{ duration: 0.32, ease: [0.32, 0.72, 0, 1] }}
            className="relative flex min-h-0 flex-1 flex-col"
          >
            <div className="pt-4 text-center">
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-primary">Step {step + 1} of {steps.length}</p>
              <DialogTitle className="mt-2 text-[28px] leading-tight">{s.title}</DialogTitle>
              <DialogDescription className="mx-auto mt-2 max-w-xs text-[15px] leading-relaxed">{s.text}</DialogDescription>
            </div>
            <div className="mt-2">{s.body}</div>
          </motion.div>
        </AnimatePresence>
        <DialogFooter className="relative mt-auto gap-1 sm:flex-col sm:space-x-0">
          <Button className="h-12 w-full rounded-full text-[15px]" onClick={() => (last ? finish() : go(step + 1))}>{last ? "Start exploring" : "Continue"}</Button>
          {!last && (
            <Button variant="ghost" className="h-11 w-full rounded-full text-muted-foreground" onClick={() => go(step + 1)}>Skip for now</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default WelcomeFlow;
