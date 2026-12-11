// Preview-only: imported first by main.tsx on the design-preview branch.
import { installDemo } from "./install";
installDemo();

// Preview debugging: show crashes on the page instead of a blank screen.
const box = () => {
  let el = document.getElementById("demo-errors");
  if (!el) {
    el = document.createElement("pre");
    el.id = "demo-errors";
    el.style.cssText = "position:fixed;left:0;right:0;bottom:0;max-height:45vh;overflow:auto;z-index:99999;background:#300;color:#fdd;font:11px monospace;padding:6px;margin:0;white-space:pre-wrap";
    document.body.appendChild(el);
  }
  return el;
};
const log = (...a: unknown[]) => {
  if (!new URLSearchParams(location.search).has("debug")) return;
  box().textContent += a.map((x) => (x instanceof Error ? `${x.message}\n${x.stack}` : typeof x === "string" ? x : JSON.stringify(x))).join(" ").slice(0, 1500) + "\n---\n";
};
window.addEventListener("error", (e) => log("error", e.error ?? e.message));
window.addEventListener("unhandledrejection", (e) => log("rejection", e.reason));
const ce = console.error.bind(console);
console.error = (...a: unknown[]) => { log("console.error", ...a); ce(...a); };

// Preview: picking a video gives a sample clip (there is no phone gallery in the preview).
const click = HTMLInputElement.prototype.click;
HTMLInputElement.prototype.click = function (this: HTMLInputElement) {
  if (this.type === "file" && this.accept.includes("video")) {
    void fetch("/demo/sample-reel.mp4").then((r) => r.blob()).then((b) => {
      const dt = new DataTransfer();
      dt.items.add(new File([b], "sample-reel.mp4", { type: "video/mp4" }));
      this.files = dt.files;
      this.dispatchEvent(new Event("change", { bubbles: true }));
    });
    return;
  }
  return click.call(this);
};
