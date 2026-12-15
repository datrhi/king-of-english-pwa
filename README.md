# King Of English (PWA)

Next.js PWA, build thành **static site** (`output: "export"`) và chạy trên
**Cloudflare Workers Static Assets** tại `https://koe.hieuintech.com`.

API + realtime: `https://api-koe.hieuintech.com/api` (repo `koe-backend`, Cloudflare Workers + D1 + Durable Objects).
Không còn chạy Docker trên Mac mini.

## Cấu hình

`.env` (được bake vào lúc build):

```
NEXT_PUBLIC_API_URL=https://api-koe.hieuintech.com/api
NEXT_PUBLIC_APP_URL=https://koe.hieuintech.com
```

Phòng chơi dùng WebSocket native tới `${NEXT_PUBLIC_API_URL}/rooms/:pin/ws`
(xem `services/socketService.ts`), không còn socket.io.

## Dev

```bash
pnpm install
pnpm dev          # Next dev server
pnpm preview      # build static + chạy bằng wrangler dev
```

## Deploy

Push lên `main` → GitHub Actions build và `wrangler deploy` (worker `koe-web`, custom domain `koe.hieuintech.com`).
Cần repository secret `CLOUDFLARE_API_TOKEN` (quyền *Workers Scripts: Edit*, *Workers Routes: Edit*, *DNS: Edit* trên zone `hieuintech.com`).

Deploy tay: `npx wrangler login && pnpm deploy`.
