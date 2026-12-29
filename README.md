# WARRATHMC Official Merchandise Store

Production-ready full-stack e-commerce platform for **WARRATH Motorcycle Club (Malaysia)** featuring a dark editorial storefront, guest checkout in MYR, CHIP Collect hosted payment integration (Sandbox-ready), customer order tracking, and a role-based Admin Dashboard.

## Architecture

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, React Router, TanStack Query, Recharts, Lucide Icons
- **Local Development / Preview Backend**: Express + TypeScript (`server.ts`) running the exact Cloudflare D1 SQLite migrations (`sql.js`) and local R2-compatible media storage with magic-byte validation
- **Cloudflare Deployment Backend**: Cloudflare Pages Functions (`functions/api/`) with D1 (`DB`) and R2 (`PRODUCT_IMAGES`) bindings configured in `wrangler.toml`
- **Payments**: CHIP Collect API (Sandbox by default, integer sen amounts, HMAC-SHA256 webhook verification, idempotent event table)

## Local Development

```bash
npm install
npm run dev
```

Run automated tests:

```bash
npm test
```

## Initial Administrator Setup

No hardcoded admin credentials exist in the codebase.

- **In Local / Preview**: Navigate to `/admin`. When no administrator exists and `ADMIN_BOOTSTRAP_PASSCODE` is unset, a secure one-time **Initial Admin Setup** form lets you create the first `super_admin` account (password hashed with `scrypt`). The form locks permanently once claimed.
- **In Cloudflare D1**: Generate a one-time bootstrap SQL statement:

```bash
ADMIN_NAME="Club Admin" ADMIN_EMAIL="admin@yourdomain.my" ADMIN_PASSWORD="StrongPassword123!" node scripts/setup/bootstrap-admin.mjs
```

Execute the printed SQL with `wrangler d1 execute warrathmc-prod-db --remote --command "..."`.

## Cloudflare Pages + D1 + R2 Deployment

```bash
# 1. Create D1 databases
npx wrangler d1 create warrathmc-dev-db
npx wrangler d1 create warrathmc-preview-db
npx wrangler d1 create warrathmc-prod-db

# 2. Update database_id values inside wrangler.toml, then apply migrations
npx wrangler d1 migrations apply warrathmc-prod-db --remote

# 3. Create R2 buckets
npx wrangler r2 bucket create warrathmc-dev-images
npx wrangler r2 bucket create warrathmc-preview-images
npx wrangler r2 bucket create warrathmc-prod-images

# 4. Configure secrets (never commit these to GitHub)
npx wrangler pages secret put CHIP_API_KEY --project-name=warrathmc-merch-store
npx wrangler pages secret put CHIP_BRAND_ID --project-name=warrathmc-merch-store
npx wrangler pages secret put CHIP_WEBHOOK_SECRET --project-name=warrathmc-merch-store

# 5. Build and deploy
npm run build
npx wrangler pages deploy dist --project-name=warrathmc-merch-store
```

Optional development sample catalog data (`scripts/seed/dev_seed.sql`):

```bash
npx wrangler d1 execute warrathmc-dev-db --local --file=scripts/seed/dev_seed.sql
```

## CHIP Collect Sandbox Testing Checklist

Set environment variables:

```env
CHIP_API_BASE_URL="https://gate.chip-in.asia/api/v1/"
CHIP_API_KEY="your_sandbox_api_key"
CHIP_BRAND_ID="your_sandbox_brand_id"
CHIP_TEST_MODE="true"
CHIP_WEBHOOK_SECRET="your_webhook_secret"
```

Verify scenarios:
1. Successful payment updates order to `paid` and deducts reserved stock once.
2. Failed payment sets `failed` / `cancelled` and releases reserved stock.
3. Duplicate webhook delivery returns HTTP 200 without double stock deduction.
4. Invalid HMAC signature returns HTTP 401.
5. Amount or currency mismatch returns HTTP 422 without marking order paid.
6. Admin Panel > Orders includes a Sandbox-only webhook test trigger when `CHIP_TEST_MODE=true`.

## Production Launch Checklist

- Replace all `(Sample)` products, images, and descriptions with approved official merchandise.
- Configure verified Malaysian shipping rates under **Admin > Content & Settings > Shipping Zones**.
- Configure verified contact details, social URLs, and official About copy.
- Set `CHIP_TEST_MODE="false"` and install production CHIP API credentials as encrypted secrets.
- Confirm initial Super Admin account is created and remove any temporary bootstrap passcode.
- Verify HTTPS custom domain and `/sitemap.xml`.
