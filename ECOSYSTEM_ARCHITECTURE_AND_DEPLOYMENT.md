# TRAVEL GO Ecosystem — Architecture, Management Center Roadmap & Cloudflare Pages Deployment Guide

> **Components**:  
> 1. `lib/` — Existing Flutter Multi-Platform Customer & Hotel Partner Application  
> 2. `backend/` & `supabase/` — Shared Backend API Gateway, Auth Service, RBAC & Database Migrations  
> 3. `admin_portal/` — Separate Web Administration Portal (Cloudflare Pages Ready)  
> 4. `public_website/` — Official Multilingual Public Website (`EN / FR / AR RTL`, Cloudflare Pages Ready)

---

## 1. Unified 3-Interface, 1-Backend Architecture

```
┌────────────────────────┐   ┌────────────────────────┐   ┌────────────────────────┐
│   Flutter Mobile/Web   │   │  admin_portal/ (Web)   │   │ public_website/ (Web)  │
│  (Customer & Partner)  │   │  (Admin / Super Admin) │   │ (EN / FR / AR + SEO)   │
└───────────┬────────────┘   └───────────┬────────────┘   └───────────┬────────────┘
            │ HTTPS + Bearer JWT         │ HTTPS + Admin JWT          │ Public Config / Search
            └────────────────────────────┼────────────────────────────┘
                                         ▼
            ┌─────────────────────────────────────────────────────────┐
            │     Shared TRAVEL GO Backend Gateway (backend/src)      │
            │  - Auth & Email Verification + Google/Apple Token Check │
            │  - Strict RBAC (super_admin, admin, partner, user)      │
            │  - Deterministic Commission Engine ($1.00 / 0.75% / 12%)│
            │  - Zero-Secret Provider Proxy (Amadeus/Duffel/Stripe)   │
            └────────────────────────────┬────────────────────────────┘
                                         ▼
            ┌─────────────────────────────────────────────────────────┐
            │   PostgreSQL / Supabase (RLS Enabled on Every Table)    │
            └─────────────────────────────────────────────────────────┘
```

---

## 2. Super Admin Bootstrap Procedure (Server-Side Only)

Public registration and client apps **cannot** assign `admin` or `super_admin` privileges.  
Provision the initial Super Admin strictly on the server:

```bash
cd backend
SUPER_ADMIN_EMAIL="founder@yourdomain.com" \
SUPER_ADMIN_PASSWORD="StrongSecurePassword123!" \
SUPER_ADMIN_NAME="Platform Founder" \
node src/scripts/bootstrap_super_admin.js
```

For production PostgreSQL/Supabase environments, execute `supabase/migrations/20261130000001_add_super_admin_and_email_verification.sql` and `20261201000001_admin_portal_management_center.sql`, then update the verified account's `public.profiles.role = 'super_admin'` directly via server-side SQL / `service_role` script.

---

## 3. Phased TRAVEL GO Management Center Roadmap

| Phase | Target Modules | Dependencies | Status |
|---|---|---|---|
| **Phase A** | Auth Overhaul, Email Verification, Google/Apple OAuth, RBAC, Super Admin Bootstrap | Backend Gateway + Supabase Schema | **Implemented & Tested** |
| **Phase B** | Core Web Admin Portal (`admin_portal/` — 15 Core Modules) | Phase A Auth & RBAC | **Implemented & Built** |
| **Phase C** | Official Public Website (`public_website/` — 11 Pages, EN/FR/AR RTL, SEO) | Public Config & Search Endpoints | **Implemented & Built** |
| **Phase D** | Management Center Core: Customer Support Tickets, Remote Config + Rollback, API Health | Phase B Core Admin | **Implemented (API + UI)** |
| **Phase E** | Management Center Growth & Governance: Coupons/Campaigns, Announcements, Fraud Monitoring, AI Insights (`[ACTUAL]` vs `[ESTIMATE]`), Multi-Admin RBAC | Phase D Telemetry & Audit Logs | **Implemented (API + UI); Expandable with Live Payment Webhooks** |

---

## 4. Cloudflare Pages Free-Plan Deployment Instructions (Manual Approval Required)

> **Important**: Automated public deployment is **disabled** until explicitly approved. Both `admin_portal/` and `public_website/` have been configured and locally verified with zero secrets bundled.

### A. Deploying `admin_portal/` on Cloudflare Pages
1. Log in to **Cloudflare Dashboard → Workers & Pages → Create → Pages → Connect to Git**.
2. Select repository `tahar1208guelma/travelgo`.
3. Configure build settings:
   - **Production branch**: `main` (only after merging approved changes)
   - **Root directory**: `admin_portal`
   - **Build command**: `npm run build`
   - **Build output directory**: `dist`
4. Add **Environment Variables** in Cloudflare Pages Settings (public values only):
   - `VITE_API_BASE_URL` = `https://api.yourdomain.com/api/v1` (HTTPS URL of your hosted `backend/`)
   - `VITE_APP_ENV` = `production`
5. Cloudflare Pages automatically serves `public/_redirects` (`/* /index.html 200`) and `public/_headers` (`X-Frame-Options: DENY`, `X-Robots-Tag: noindex, nofollow`).
6. Initially use the free `*.pages.dev` subdomain; later bind `admin.yourdomain.com` under **Custom domains** without modifying code.

### B. Deploying `public_website/` on Cloudflare Pages
1. Create a **separate** Cloudflare Pages project connected to the same repository.
2. Configure build settings:
   - **Root directory**: `public_website`
   - **Build command**: `npm run build`
   - **Build output directory**: `dist`
3. Add **Environment Variables** (public values only):
   - `VITE_API_BASE_URL` = `https://api.yourdomain.com/api/v1`
   - `VITE_GITHUB_RELEASES_URL` = `https://github.com/tahar1208guelma/travelgo/releases`
   - `VITE_CONTACT_EMAIL` = `support@yourdomain.com`
4. Included SEO & routing assets: `public/robots.txt`, `public/sitemap.xml`, `public/_redirects`, `public/_headers`.

### C. Cloudflare Pages Free-Plan Limitations & Backend Note
- Cloudflare Pages Free Plan provides **unlimited bandwidth** for static assets, **500 builds/month**, and **1 concurrent build** (sufficient for static SPAs). Failed builds never overwrite the last active deployment.
- **Important**: Cloudflare Pages hosts static frontend assets only — **never** host Node.js secrets or database credentials on Pages. Host `backend/` separately on a TLS-enabled Node runtime (e.g., Cloud Run, Fly.io, Railway, Render, or VPS) with `NODE_ENV=production`, strong `JWT_SECRET`, `DATABASE_URL`, and OAuth/GDS secrets.

---

## 5. External Credentials Required for Live Production Providers

- **Google OAuth**: `GOOGLE_CLIENT_ID` (Web/Android/iOS OAuth Client IDs configured in Google Cloud Console & backend).
- **Apple Sign-In**: `APPLE_CLIENT_ID`, `APPLE_TEAM_ID`, Services ID & Key ID configured in Apple Developer Portal.
- **GDS / Flights & Hotels**: `AMADEUS_CLIENT_ID`, `AMADEUS_CLIENT_SECRET`, `DUFFEL_ACCESS_TOKEN`, `TRAVELPAYOUTS_API_TOKEN`.
- **Payments**: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` (or `CIB_MERCHANT_KEY` / `CIB_TERMINAL_ID`).
- **Database**: `DATABASE_URL` / `SUPABASE_URL` / `SUPABASE_ANON_KEY` / `SUPABASE_SERVICE_ROLE_KEY` (backend only).
