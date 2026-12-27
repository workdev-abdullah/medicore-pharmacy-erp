# MEDICORE — Production-Ready Pharmacy ERP, Retail POS, Wholesale B2B & Online Ordering

## 1. Local Windows 11 Setup (Existing MongoDB 8.x `rs0` Replica Set)

### Prerequisites
- Windows 11
- Node.js v22+
- `pnpm` v9+ (`corepack enable`)
- Local MongoDB 8.2+ Windows Service with Replica Set `rs0` initialized

### Step 1: Verify Local MongoDB `rs0` Is PRIMARY
```powershell
mongosh "mongodb://127.0.0.1:27017/?replicaSet=rs0" --quiet --eval "rs.status().myState"
# Expected output: 1 (PRIMARY)
```

### Step 2: Configure Safe Environment (Local `rs0` — No Silent Atlas Fallback)
```powershell
Copy-Item .env.example .env
```
Open `.env` and set:
- `MONGODB_URI=mongodb://127.0.0.1:27017/medicore?replicaSet=rs0`
- `JWT_ACCESS_SECRET=<generate a random 64-character secret>`
- `SEED_ADMIN_EMAIL=<your admin email>`
- `SEED_ADMIN_PASSWORD=<strong password, min 10 chars>`

*(Note: In `development`, `apps/server/src/config/env.ts` explicitly blocks `mongodb+srv://` / Atlas URIs unless `ALLOW_ATLAS_IN_DEV=true`, and checks `apps/server/.env` before root `.env` so an old root or shell Atlas URI can never silently hijack local development.)*

### Step 3: Install, Build, Typecheck & Test
```powershell
pnpm install --frozen-lockfile
pnpm build:pnpm
pnpm -r typecheck
pnpm -r lint
pnpm -r test
pnpm test:integration
```

### Step 4: Sync Database Indexes & Run Safe Initial Seed
```powershell
pnpm sync-indexes
pnpm seed
```

### Step 5: Start All Apps
```powershell
# Run in separate tabs or via parallel runner:
pnpm dev:server      # Backend API: http://localhost:5000/api/v1/health
pnpm dev:web         # Admin / POS Web: http://localhost:5173
pnpm dev:storefront  # Customer Storefront: http://localhost:5174
```
