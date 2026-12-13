# Subscript Write signaling

This is a standalone Cloudflare Worker for the `y-webrtc` signaling step used by Write's peer-to-peer collaboration. It is intentionally isolated from the main app package and can be deployed independently with Wrangler.

## What it does

- Accepts WebSocket upgrades
- Implements the small `y-webrtc` pub/sub signaling protocol (`subscribe`, `unsubscribe`, `publish`, `ping`)
- Routes every connection to one Durable Object instance (`idFromName("global")`), which keeps the room registry in memory so all signaling clients share it

This worker only handles peer discovery and signal fanout. It does not carry document state; the actual sync remains peer-to-peer over WebRTC.

## How it runs

- **One instance for every room.** All rooms go through the same Durable Object, so a single deployment has a single broker. Each socket's subscribed topics are saved in its WebSocket attachment, so the registry survives the Durable Object hibernating between messages.
- **The registry is lost on redeploy.** Redeploying the worker (or Cloudflare restarting the Durable Object) closes every socket and drops the room registry. Write's `y-webrtc` clients reconnect and re-subscribe on their own, so rooms recover without anyone reloading: a writer who joins after a relay restart syncs right away.

## It is an open relay

A self-hosted worker accepts any `y-webrtc` client, not just your copy of Write:

- It doesn't check the `Origin` header.
- It doesn't authenticate clients.
- It sets no limits on the number of topics a socket subscribes to or on message size.

Nobody can read a Write draft through it (see [What the signaling relay can see](../README.md#what-the-signaling-relay-can-see)), but anyone who finds the URL can use it to relay their own traffic on your Cloudflare account. If that matters to you, put it behind [Cloudflare rate limiting](https://developers.cloudflare.com/waf/rate-limiting-rules/) (a rate-limiting rule on the worker's hostname) or a similar control, or add an `Origin` check to `src/index.ts`.

## Local development

From the repository root:

```sh
pnpm install
pnpm --dir signaling dev
```

Wrangler prints `Ready on http://<host>:<port>`, such as `http://localhost:8787` or `http://127.0.0.1:8787` depending on the Wrangler version. Use the same host and port with the `ws://` scheme as the signaling endpoint: set `VITE_SIGNALING_URL=ws://localhost:8787` (with your host and port) in `../app/.env.local`, then start the app from the repository root with `pnpm dev`.

Run the unit tests:

```sh
pnpm --dir signaling test
```

Add `-- --coverage` for a coverage report.

### Testing the app against the local worker

To see two writers pair through your worker on one machine, open the app in two separate Chromium browser profiles, share a script in one, and open the invite link in the other. Start both profiles with `--disable-features=WebRtcHideLocalIpsWithMdns`, for example:

```sh
chromium --user-data-dir=/tmp/write-a --disable-features=WebRtcHideLocalIpsWithMdns http://localhost:1430
chromium --user-data-dir=/tmp/write-b --disable-features=WebRtcHideLocalIpsWithMdns http://localhost:1430
```

Without the flag, Chromium hides local addresses behind mDNS names that the two profiles can't resolve to each other, so both show **2 in room** (signaling works) but the script never syncs (the WebRTC connection doesn't).

The browser end-to-end tests in `app/e2e` don't use this worker. They route signaling to an in-process stand-in, [`app/e2e/signaling.ts`](../app/e2e/signaling.ts), so test changes to the worker here and against the app by hand.

## Deploy

```sh
pnpm install
pnpm --dir signaling run deploy
```

After deploy, Cloudflare will give you a Worker URL such as:

```txt
wss://subscript-write-signaling.<your-account>.workers.dev
```

Use that URL as `VITE_SIGNALING_URL` when building the app.

## Do you need to self-host this?

No. By default `VITE_SIGNALING_URL` points at the public `wss://y-webrtc-signaling.fly.dev` and `wss://y-webrtc.fly.dev` relays, so Write works out of the box without deploying anything. These are community-run relays with no uptime guarantee; for production, deploy your own worker.

Write is local-first: your script never leaves your browser except peer-to-peer over WebRTC. This worker (or the public relays) only helps two browsers find each other; it never sees document content. Write subscribes with a hash of the share link's room key and encrypts signaling messages with the key itself, so a relay can't learn the key, join the room, or read the draft. If you'd rather not depend on a third-party relay, deploy your own copy with the steps above and point `VITE_SIGNALING_URL` at it.
