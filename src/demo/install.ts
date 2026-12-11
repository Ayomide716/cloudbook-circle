// Preview-only: answers the app's database calls with sample data so the design preview works
// without an account. Nothing here reaches a real server.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { tables, rpcs, ME, meProfile } from "./fixtures";

type Row = Record<string, any>;

const FK_TABLE: Record<string, string> = {
  user_id: "profiles", sender_id: "profiles", receiver_id: "profiles", friend_id: "profiles",
  actor_id: "profiles", created_by: "profiles", viewer_id: "profiles", profile_id: "profiles",
  blocker_id: "profiles", blocked_id: "profiles", author_id: "profiles", seller_id: "profiles",
  group_id: "groups", post_id: "posts", story_id: "stories",
};

function cast(v: string): any {
  if (v === "null") return null;
  if (v === "true") return true;
  if (v === "false") return false;
  return v;
}

function test(row: Row, col: string, op: string, val: string): boolean {
  const cell = row[col.split("->")[0]];
  if (!(col.split("->")[0] in row)) return true; // unknown column: don't filter
  const s = cell == null ? null : String(cell);
  switch (op) {
    case "eq": return s === String(cast(val));
    case "neq": return s !== String(cast(val));
    case "is": return val === "null" ? cell == null : cell === cast(val);
    case "in": return val.replace(/^\(|\)$/g, "").split(",").map((x) => x.replace(/^"|"$/g, "")).includes(s ?? "");
    case "gt": return s != null && s > val;
    case "gte": return s != null && s >= val;
    case "lt": return s != null && s < val;
    case "lte": return s != null && s <= val;
    case "ilike": case "like": {
      const re = new RegExp("^" + decodeURIComponent(val).replace(/[%*]/g, ".*") + "$", "i");
      return re.test(s ?? "");
    }
    default: return true;
  }
}

// or=(a.eq.1,and(b.eq.2,c.eq.3))
function splitTop(s: string): string[] {
  const out: string[] = []; let depth = 0; let cur = "";
  for (const ch of s) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) { out.push(cur); cur = ""; } else cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}
function evalLogic(row: Row, expr: string, mode: "or" | "and"): boolean {
  const parts = splitTop(expr.replace(/^\(|\)$/g, ""));
  const res = parts.map((p) => {
    if (p.startsWith("and(")) return evalLogic(row, p.slice(3), "and");
    if (p.startsWith("or(")) return evalLogic(row, p.slice(2), "or");
    const m = p.match(/^([^.]+)\.(not\.)?(\w+)\.(.*)$/);
    if (!m) return true;
    const r = test(row, m[1], m[3], m[4]);
    return m[2] ? !r : r;
  });
  return mode === "or" ? res.some(Boolean) : res.every(Boolean);
}

function embed(table: string, row: Row, select: string): Row {
  const out = { ...row };
  const re = /(\w+)(?::(\w+))?(?:!(\w+))?\s*\(/g;
  let m: RegExpExecArray | null;
  let depth = 0;
  // only top-level embeds
  for (let i = 0; i < select.length; i++) {
    if (select[i] === "(") depth++;
    if (select[i] === ")") depth--;
    if (depth !== 0) continue;
    // Start only at the beginning of a name, not partway through "alias:fk" or a word.
    if (i > 0 && /[\w:!]/.test(select[i - 1])) continue;
    re.lastIndex = i;
    m = re.exec(select);
    if (!m || m.index !== i) continue;
    const [, alias, x, hint] = m;
    let fk: string | undefined;
    let target: string | undefined;
    if (x && x in row) { fk = x; target = FK_TABLE[x] ?? "profiles"; }
    else {
      target = x && tables[x] ? x : tables[alias] ? alias : FK_TABLE[x ?? ""] ?? "profiles";
      const hintCol = hint?.match(/_(\w+_id)_fkey$/)?.[1] ?? (hint && hint in row ? hint : undefined);
      if (hintCol && hintCol in row) fk = hintCol;
      else if (target === "profiles") fk = ["user_id", "sender_id", "actor_id", "created_by"].find((c) => c in row);
      else if (`${target.replace(/s$/, "")}_id` in row) fk = `${target.replace(/s$/, "")}_id`;
    }
    if (fk) {
      out[alias] = (tables[target] ?? []).find((r) => r.id === row[fk!]) ?? null;
    } else {
      const back = `${table.replace(/s$/, "")}_id`;
      const rel = (tables[target] ?? []).filter((r) => r[back] === row.id);
      const inner = select.slice(m.index + m[0].length);
      out[alias] = /^\s*count\s*\)/.test(inner) ? [{ count: rel.length }] : rel;
    }
  }
  return out;
}

function respond(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

function rest(url: URL, init: RequestInit & { headers?: any }): Response {
  const headers = new Headers(init.headers);
  const method = (init.method ?? "GET").toUpperCase();
  const path = url.pathname.replace(/^\/rest\/v1\//, "");
  if (path.startsWith("rpc/")) {
    const fn = path.slice(4);
    const args = init.body ? JSON.parse(String(init.body)) : Object.fromEntries(url.searchParams);
    const result = rpcs[fn] ? rpcs[fn](args) : fn.startsWith("is_") ? false : [];
    return respond(result);
  }
  const table = path;
  const list = (tables[table] ??= []);
  const params = [...url.searchParams.entries()];
  const filt = (r: Row) =>
    params.every(([k, v]) => {
      if (["select", "order", "limit", "offset", "on_conflict", "columns"].includes(k)) return true;
      if (k === "or") return evalLogic(r, v, "or");
      if (k === "and") return evalLogic(r, v, "and");
      const m = v.match(/^(not\.)?(\w+)\.(.*)$/);
      if (!m) return true;
      const ok = test(r, k, m[2], m[3]);
      return m[1] ? !ok : ok;
    });

  if (method === "POST") {
    const body = init.body ? JSON.parse(String(init.body)) : {};
    const rows = (Array.isArray(body) ? body : [body]).map((r: Row) => ({
      id: crypto.randomUUID(), created_at: new Date().toISOString(), ...r,
    }));
    list.push(...rows);
    const single = headers.get("Accept")?.includes("vnd.pgrst.object");
    return headers.get("Prefer")?.includes("return=representation") ? respond(single ? rows[0] : rows, 201) : respond(null, 201);
  }
  if (method === "PATCH") {
    const body = init.body ? JSON.parse(String(init.body)) : {};
    const hit = list.filter(filt);
    hit.forEach((r) => Object.assign(r, body));
    return headers.get("Prefer")?.includes("return=representation") ? respond(hit) : respond(null, 204);
  }
  if (method === "DELETE") {
    const keep = list.filter((r) => !filt(r));
    tables[table] = keep;
    return respond(null, 204);
  }

  let rows = list.filter(filt);
  const order = url.searchParams.get("order");
  if (order) {
    const [col, dir] = order.split(",")[0].split(".");
    rows = [...rows].sort((a, b) => (String(a[col] ?? "") < String(b[col] ?? "") ? -1 : 1) * (dir === "desc" ? -1 : 1));
  }
  const limit = Number(url.searchParams.get("limit") ?? 0);
  if (limit) rows = rows.slice(0, limit);
  const select = url.searchParams.get("select") ?? "*";
  rows = rows.map((r) => embed(table, r, select));
  const total = rows.length;
  const extra = { "Content-Range": `0-${Math.max(total - 1, 0)}/${total}` };
  if (method === "HEAD") return new Response(null, { status: 200, headers: extra });
  if (headers.get("Accept")?.includes("vnd.pgrst.object")) {
    return rows[0] ? respond(rows[0], 200, extra) : respond({ code: "PGRST116", message: "no rows" }, 406);
  }
  return respond(rows, 200, extra);
}

const user = {
  id: ME,
  aud: "authenticated",
  role: "authenticated",
  email: "kemi@example.com",
  email_confirmed_at: "2026-01-01T00:00:00Z",
  app_metadata: { provider: "email" },
  user_metadata: { full_name: meProfile.full_name, avatar_url: meProfile.avatar_url },
  created_at: "2026-01-01T00:00:00Z",
};

export function installDemo() {
  const base = String(import.meta.env.VITE_SUPABASE_URL);
  const host = new URL(base).hostname;
  const ref = host.split(".")[0];
  const exp = Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 30;
  const jwt = [btoa('{"alg":"none"}'), btoa(JSON.stringify({ sub: ME, exp, role: "authenticated", aud: "authenticated" })), "demo"].join(".");
  localStorage.setItem(
    `sb-${ref}-auth-token`,
    JSON.stringify({ access_token: jwt, refresh_token: "demo", token_type: "bearer", expires_in: 2592000, expires_at: exp, user }),
  );
  // No welcome tour or "turn on notifications" prompts over the preview.
  localStorage.setItem("ember:welcome-done", "1");

  const real = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, location.href);
    if (url.hostname !== host) return real(input, init);
    if ((globalThis as any).__demoLog) (globalThis as any).__demoLog.push(Math.round(performance.now()) + " " + `${init.method ?? "GET"} ${url.pathname}${url.search}`.slice(0, 200));
    if (input instanceof Request && !init.method) init = { method: input.method, headers: input.headers, body: await input.text().catch(() => undefined) };
    await new Promise((r) => setTimeout(r, 120));
    if (url.pathname.startsWith("/functions/v1/ai-chat")) {
      // A canned answer, streamed word by word like the real one.
      const words = "Here are three ideas for Saturday in Lagos:\n\n1. **Morning:** a run along the Lekki-Ikoyi bridge with Lagos Runners.\n2. **Afternoon:** small chops and a book at a cafe in Ikoyi.\n3. **Evening:** live music at Terra Kulture.\n\nWant me to turn one into a post?".split(/(?<= )/);
      const enc = new TextEncoder();
      const body = new ReadableStream({
        async start(c) {
          for (const w of words) { c.enqueue(enc.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: w } }] })}\n\n`)); await new Promise((r) => setTimeout(r, 35)); }
          c.enqueue(enc.encode("data: [DONE]\n\n")); c.close();
        },
      });
      return new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } });
    }
    if (url.pathname.startsWith("/storage/v1/object")) return respond({ Key: url.pathname, Id: crypto.randomUUID() });
    if (url.pathname.startsWith("/rest/v1/")) return rest(url, init);
    if (url.pathname.startsWith("/auth/v1/user")) return respond(user);
    if (url.pathname.startsWith("/auth/v1/token")) return respond({ access_token: jwt, refresh_token: "demo", expires_in: 2592000, expires_at: exp, token_type: "bearer", user });
    return respond({});
  };
  // Uploads (photos, videos) "succeed" straight away in the preview; nothing leaves the browser.
  const open = XMLHttpRequest.prototype.open;
  const send = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (this: XMLHttpRequest & { __demo?: boolean }, method: string, u: string | URL, ...rest: unknown[]) {
    this.__demo = new URL(String(u), location.href).hostname !== location.hostname;
    return (open as (...a: unknown[]) => void).call(this, method, u, ...rest);
  };
  XMLHttpRequest.prototype.send = function (this: XMLHttpRequest & { __demo?: boolean }, body?: Document | XMLHttpRequestBodyInit | null) {
    if (!this.__demo) return send.call(this, body);
    const xhr = this;
    Object.defineProperty(xhr, "status", { value: 200 });
    Object.defineProperty(xhr, "responseText", { value: "{}" });
    let p = 0;
    const tick = () => {
      p = Math.min(100, p + 25);
      (xhr.upload.onprogress as ((e: ProgressEvent) => void) | null)?.(new ProgressEvent("progress", { lengthComputable: true, loaded: p, total: 100 }));
      if (p < 100) setTimeout(tick, 150);
      else xhr.onload?.call(xhr, new ProgressEvent("load"));
    };
    setTimeout(tick, 150);
  };
  // The realtime socket has nowhere to connect in the preview.
  const RealWS = window.WebSocket;
  window.WebSocket = class extends RealWS {
    constructor(u: string | URL, p?: string | string[]) {
      super(String(u).includes(host) ? "wss://127.0.0.1:1" : u, p);
    }
  } as typeof WebSocket;
}
