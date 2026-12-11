import { useState, useEffect, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { ArrowUp } from "@/components/icons";
import { m as motion, AnimatePresence } from "framer-motion";
import { dbChannel } from "@/lib/realtime";

interface NewPostsBannerProps {
  onRefresh: () => void;
  lastFetchTime: Date;
  /** Your own new posts are already at the top, so they don't count. */
  currentUserId?: string;
}

const NewPostsBanner = ({ onRefresh, lastFetchTime, currentUserId }: NewPostsBannerProps) => {
  const [newCount, setNewCount] = useState(0);
  const countRef = useRef(0);

  useEffect(() => {
    const channel = dbChannel("new-posts-banner")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "posts" }, (payload) => {
        if ((payload.new as { user_id?: string }).user_id === currentUserId) return;
        countRef.current += 1;
        setNewCount(countRef.current);
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [currentUserId]);

  // Reset count when lastFetchTime changes (user refreshed)
  useEffect(() => {
    countRef.current = 0;
    setNewCount(0);
  }, [lastFetchTime]);

  const handleClick = () => {
    onRefresh();
    countRef.current = 0;
    setNewCount(0);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    // Centred by a full-width row, so the pill's own motion never fights a translate.
    <div className="pointer-events-none fixed inset-x-0 top-[calc(env(safe-area-inset-top,0px)+4.25rem)] z-40 flex justify-center">
      <AnimatePresence>
        {newCount > 0 && (
          <motion.button
            initial={{ y: -18, opacity: 0, scale: 0.94 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: -14, opacity: 0, scale: 0.96 }}
            transition={{ type: "spring", stiffness: 420, damping: 32 }}
            onClick={handleClick}
            className="glass-dock press pointer-events-auto flex h-9 items-center gap-1.5 rounded-full pl-3 pr-4 text-[14px] font-semibold text-foreground"
          >
            <ArrowUp className="h-4 w-4" />
            {newCount === 1 ? "1 new post" : `${newCount} new posts`}
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  );
};

export default NewPostsBanner;
