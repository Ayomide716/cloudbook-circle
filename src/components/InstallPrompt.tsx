import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Download, X } from "@/components/icons";
import { m as motion, AnimatePresence } from "framer-motion";

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

/** Closing the banner keeps it away for two weeks. */
const DISMISS_KEY = "ember:install-dismissed-at";
const QUIET_FOR_MS = 14 * 24 * 60 * 60 * 1000;
const recentlyDismissed = () => {
  try {
    const at = Number(localStorage.getItem(DISMISS_KEY));
    return Number.isFinite(at) && at > 0 && Date.now() - at < QUIET_FOR_MS;
  } catch {
    return false;
  }
};

const InstallPrompt = () => {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [dismissed, setDismissed] = useState(recentlyDismissed);
  const dismiss = () => {
    try { localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch { /* shows again next visit */ }
    setDismissed(true);
  };
  const [isInstalled, setIsInstalled] = useState(false);

  useEffect(() => {
    // Check if already installed
    if (window.matchMedia("(display-mode: standalone)").matches) {
      setIsInstalled(true);
      return;
    }

    const handler = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    window.addEventListener("beforeinstallprompt", handler);
    window.addEventListener("appinstalled", () => setIsInstalled(true));

    return () => window.removeEventListener("beforeinstallprompt", handler);
  }, []);

  const handleInstall = async () => {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === "accepted") setIsInstalled(true);
    setDeferredPrompt(null);
  };

  if (isInstalled || dismissed || !deferredPrompt) return null;

  return (
    <AnimatePresence>
      {/* A small pill above the tab bar, so it never covers much of the page. */}
      <motion.div
        initial={{ y: 40, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: 40, opacity: 0 }}
        transition={{ type: "spring", stiffness: 300, damping: 26 }}
        className="fixed inset-x-0 bottom-[calc(6.25rem+env(safe-area-inset-bottom,0px))] z-40 mx-auto flex w-fit max-w-[calc(100%-2rem)] items-center gap-2 rounded-full border border-border/60 bg-card/95 py-1.5 pl-4 pr-1.5 shadow-[0_10px_30px_-12px_rgba(34,32,28,0.35)] backdrop-blur md:bottom-6 md:left-auto md:right-6 md:mx-0"
      >
        <Download className="h-4 w-4 shrink-0 text-primary" />
        <p className="whitespace-nowrap text-[13.5px] font-medium">Get the Ember app</p>
        <Button size="sm" className="h-8 rounded-full px-3.5 text-[13px]" onClick={handleInstall}>
          Install
        </Button>
        <button aria-label="Dismiss" onClick={dismiss} className="flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground">
          <X className="h-4 w-4" />
        </button>
      </motion.div>
    </AnimatePresence>
  );
};

export default InstallPrompt;
