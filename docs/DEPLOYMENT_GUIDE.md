# MEDICORE — Production Deployment, Reverse Proxy & MongoDB Backup Guide

## 1. Production Build & Startup
```powershell
pnpm install --frozen-lockfile
pnpm build:pnpm
pnpm sync-indexes
```
Start backend with `NODE_ENV=production`:
```powershell
node apps/server/dist/server.js
```
Serve static builds `apps/web/dist` (Admin/POS) and `apps/storefront/dist` (Customer Storefront) behind Nginx or Caddy with HTTPS (TLS 1.2/1.3).

## 2. Reverse Proxy (Nginx Example)
- Route `/api/v1/` -> `http://127.0.0.1:5000` with `X-Forwarded-For`, `X-Forwarded-Proto`, and `proxy_read_timeout 60s`.
- Admin domain (`admin.yourpharmacy.in`) -> `apps/web/dist` with SPA fallback `try_files $uri /index.html;`.
- Storefront domain (`shop.yourpharmacy.in`) -> `apps/storefront/dist` with SPA fallback.
- Set `CORS_ORIGIN=https://admin.yourpharmacy.in,https://shop.yourpharmacy.in`.
- Monitor `GET /api/v1/health` (returns HTTP 200 when MongoDB is connected, 503 when degraded).

## 3. MongoDB Replica Set Backup & Restore (Windows / Linux)
```powershell
# Daily encrypted-volume backup (point-in-time oplog consistent on rs0)
mongodump --uri="mongodb://127.0.0.1:27017/medicore?replicaSet=rs0" --oplog --gzip --out="D:\Backups\medicore-$(Get-Date -Format yyyyMMdd-HHmm)"

# Restore drill (into staging DB first)
mongorestore --uri="mongodb://127.0.0.1:27017/?replicaSet=rs0" --gzip --oplogReplay "D:\Backups\medicore-YYYYMMDD-HHmm"
```
Never store backups inside the web root or commit dumps to Git.
