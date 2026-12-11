/** The main tabs, in the tab bar's order. Reels and Chats have their own swipes, so they're only ever targets. */
export const SWIPE_TABS = ["/", "/reels", "/messages", "/menu"];
/** Sent while a swipe is under way: detail.progress runs from -1 (previous tab) to 1 (next), 0 when it ends. */
export const TAB_DRAG_EVENT = "ember:tab-drag";
