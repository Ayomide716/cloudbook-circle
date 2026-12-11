import { useConfirm } from "@/components/Confirm";
import { useToast } from "@/components/Toast";
import { friendlyError } from "@/lib/errors";
import { haptic } from "@/lib/haptics";
import { removeOffline, saveOffline, useOffline, type OfflineVideo } from "@/lib/offline";

type Item = Omit<OfflineVideo, "file" | "bytes" | "savedAt">;

/** Save for offline / Remove offline copy, with its progress, for one video. */
export function useSaveOffline(item: Item | null) {
  const { list, progress } = useOffline();
  const toast = useToast();
  const confirm = useConfirm();
  const url = item?.url ?? "";
  const saved = !!item && list.some((v) => v.url === url);
  const pct = item && progress[url] !== undefined ? progress[url] : null;
  const toggle = async () => {
    if (!item || pct !== null) return;
    if (saved) {
      const yes = await confirm({ title: "Remove the offline copy?", body: "You can still watch it online.", confirm: "Remove" });
      if (!yes) return;
      await removeOffline(url);
      toast.show("Offline copy removed");
      return;
    }
    haptic.light();
    toast.show("Saving for offline…");
    try {
      await saveOffline(item);
      haptic.success();
      toast.show("Saved. Watch it any time in Menu → Offline videos", "success");
    } catch (e) {
      toast.show(friendlyError(e), "error");
    }
  };
  return { saved, pct, toggle };
}
