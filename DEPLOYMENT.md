# CampusTalk Deployment Guide

CampusTalk is ready to deploy directly from this folder to **Vercel**, **Netlify**, or any **Node.js / container host** (Render, Railway, Fly.io, DigitalOcean, VPS).

---

## Required Setup on Any Third-Party Host (2 Steps)

1. **Add `GEMINI_API_KEY` as a server-side environment variable** in your hosting dashboard (never prefix it with `VITE_`).
   - Required for live Student ID verification (`POST /api/verify-id`).
2. **Authorize your new live domain in Firebase Console:**
   - Open Firebase Console → **Authentication → Settings → Authorized domains** → click **Add domain** and paste your deployed domain (e.g., `your-app.vercel.app`, `your-app.netlify.app`, or your custom domain).
   - Also make sure **Email/Password** (and **Google**) are enabled under **Authentication → Sign-in method**.

---

## Option 1: Vercel (Zero-Config Serverless)

1. Upload/import this repository or folder to Vercel.
   - `vercel.json` automatically builds the Vite frontend and deploys `/api/verify-id` and `/api/health` as Serverless Functions.
2. In **Project Settings → Environment Variables**, add:
   - `GEMINI_API_KEY` = your Gemini API key
3. Deploy!
   - Student ID verification runs via `/api/verify-id`.
   - Real-time presence, online counts, friend status, Global Chat, and strict same-university Interest Chat automatically switch to **Firestore Real-Time Mode** (since Vercel does not run persistent WebSocket servers).

---

## Option 2: Netlify (Zero-Config Serverless)

1. Upload/import this repository or folder to Netlify.
   - `netlify.toml` automatically builds `dist/` and deploys `netlify/functions/verify-id.ts` and `netlify/functions/health.ts`, redirecting `/api/*` to them.
2. In **Site configuration → Environment variables**, add:
   - `GEMINI_API_KEY` = your Gemini API key
3. Deploy!
   - Real-time chat, matching, and presence automatically use **Firestore Real-Time Mode**.

---

## Option 3: Cloudflare Pages (GitHub or Wrangler CLI)

Cloudflare's **direct drag-and-drop folder uploader** rejects raw project folders containing `.ts`/`.tsx` files (`TypeScript files were found`). Use **GitHub integration** on **Pages** instead so both the Vite app (`dist/`) **and** `functions/api/verify-id.ts` deploy together:

- **Via GitHub (Recommended — Cloudflare Pages):**
  1. Push this folder to your GitHub repository.
  2. In Cloudflare Dashboard → **Workers & Pages → Create**.
  3. At the bottom of the Create screen, click **Looking to deploy Pages? Get started** (do not use the default Worker card).
  4. Click **Import an existing Git repository** → select your repo → **Begin setup**.
  5. Build settings:
     - **Framework preset:** `Vite`
     - **Build command:** `npm run build`
     - **Build output directory:** `dist`
  6. Add environment variable (or add later under **Settings → Variables and Secrets**):
     - `GEMINI_API_KEY` (mark as **Secret / Encrypt**)
  7. Click **Save and Deploy**! (Real-time chat automatically uses **Firestore Real-Time Mode**.)
- **Via Wrangler CLI (from your computer):**
  1. `npm install && npm run build`
  2. `npx wrangler pages deploy dist`
  3. `npx wrangler pages secret put GEMINI_API_KEY`

---

## Option 4: Render / Railway / Fly.io / VPS / Docker (Native WebSockets + API)

Use this option if you want the dedicated Node.js WebSocket server for ultra-low-latency matching at high concurrency:

- **Build command:** `npm run build && npm run build:server`
- **Start command:** `npm run start:prod`
- **Environment variables:**
  - `GEMINI_API_KEY` = your Gemini API key
  - `PORT` = automatically set by host (defaults to `3000`)
  - `APP_URL` = your live HTTPS URL (optional, auto-detected on Render/Vercel/Netlify)
  - `ALLOWED_ORIGINS` = comma-separated origins only if frontend and backend live on separate domains

Included helper configs:
- `render.yaml` (Render Blueprint)
- `Procfile` (Railway / Heroku / PaaS)
- `Dockerfile` (multi-stage Node 22 container)

---

## Optional Split-Host Setup (Frontend on Vercel/Netlify + Backend on Render/Railway)

If you host the frontend and Node server on two different domains:
1. On the frontend host, set:
   - `VITE_API_BASE_URL=https://your-node-backend.onrender.com`
   - `VITE_WS_URL=wss://your-node-backend.onrender.com/ws`
2. On the Node backend host, set:
   - `ALLOWED_ORIGINS=https://your-frontend.vercel.app`
   - `GEMINI_API_KEY=...`
