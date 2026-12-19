# Ember video server (HLS)

Runs on an Oracle Cloud Always Free Ampere server (Ubuntu 24.04, Johannesburg). `cloud-init.yaml`
sets it up when the server is created: ffmpeg, Node, Caddy (HTTPS on `<ip-with-dashes>.sslip.io`),
ports 80 and 443 open, and `server.mjs` running as `ember-video`.

- `GET /hls?src=<Ember video address>` gives `{ url }` once the HLS is made, or `{ state: "making" }`.
- HLS files are served from `/h/<key>/master.m3u8` (720p and 360p, 4 second pieces).
- Only Ember's own storage hosts (ALLOWED_HOSTS) are accepted. No keys or secrets on the server.
- The disk is kept under 80% full; removed videos are remade the next time they're asked for.

The app turns it on by setting `HLS_BASE` in `mobile/src/lib/hls.ts` to `https://<ip-with-dashes>.sslip.io`.
