# XEQI LIVE

XEQI LIVE is a real-time social live streaming, multi-seat voice party room, virtual gifting, VIP membership, and community platform built with React, TypeScript, Vite, Tailwind CSS, Express, Firebase, and Agora RTC.

## Folder Structure

- `server.ts` — Express server with Firebase ID token verification, Agora RTC token builder (`/api/agora/token`), Stripe Checkout verification (`/api/payments/*`), rate limiting, and Vite SPA serving.
- `src/App.tsx` — Main application shell with 5-tab navigation (`Home`, `Party`, `Store`, `Inbox`, `Me`).
- `src/context/AuthContext.tsx` — Firebase Auth provider (Google, Email/Password, Phone OTP, Email Verification, Password Reset, Account Deletion).
- `src/lib/firebase.ts` — Firebase Auth, Firestore, Storage, App Check initialization, and structured error handling.
- `src/lib/agoraService.ts` — Agora Web SDK controller with strict room audio isolation.
- `src/lib/firestoreService.ts` — Atomic Firestore transactions for gifting, store purchases, VIP upgrades, follows, blocking, and reporting.
- `src/components/` — Modular views for Home, Live Room, Party Discovery, Party Room, Store/VIP, Inbox, Profile, and Admin Console.
- `firestore.rules`, `storage.rules`, `firestore.indexes.json` — Production Firebase security rules and composite indexes.
- `functions/` — Firebase Cloud Functions v2 TypeScript source (`generateAgoraToken`, `startLiveSession`, `endLiveSession`, `sendGiftTransaction`, `adminManageUser`).
- `vercel.json` — Vercel SPA routing fallback and security headers.

## Required Environment Variables

Configure these in your server Secrets / `.env` / Vercel Environment Variables (never commit secrets):

- `AGORA_APP_ID` — Public Agora App ID from Agora Console.
- `AGORA_APP_CERTIFICATE` — Private Agora App Certificate (server-only).
- `STRIPE_SECRET_KEY` — Server-side Stripe secret key for real coin purchases.
- `STRIPE_WEBHOOK_SECRET` — Stripe webhook signing secret.
- `VITE_FIREBASE_APP_CHECK_SITE_KEY` — Optional reCAPTCHA v3 / Enterprise site key for Firebase App Check.
- `APP_URL` — Public HTTPS URL of your deployed app.

## Firebase Setup & Deployment

1. Enable **Google**, **Email/Password**, and (optionally) **Phone** sign-in providers in Firebase Console -> Authentication -> Sign-in method.
2. Enable **Cloud Firestore** and **Firebase Storage** in Firebase Console.
3. Deploy rules and indexes:
   ```bash
   firebase deploy --only firestore:rules,firestore:indexes,storage
   ```
4. Deploy Cloud Functions (requires Firebase Blaze plan):
   ```bash
   cd functions && npm install && npm run build
   firebase functions:secrets:set AGORA_APP_ID
   firebase functions:secrets:set AGORA_APP_CERTIFICATE
   firebase deploy --only functions
   ```

## GitHub & Vercel Deployment

1. Push the repository to GitHub (`.env` and secrets are excluded via `.gitignore`):
   ```bash
   git init
   git add .
   git commit -m "Initial XEQI LIVE release"
   git branch -M main
   git remote add origin <YOUR_GITHUB_REPO_URL>
   git push -u origin main
   ```
2. Import the GitHub repository into **Vercel**:
   - Build Command: `npm run build`
   - Output Directory: `dist`
   - Add the environment variables listed above in **Vercel -> Project Settings -> Environment Variables**.
   - Note: On Firebase Spark (Free) plan, `/api/*` runs as Vercel Serverless Functions (`api/*.ts`) for server-side Agora token signing, Stripe verification, call authorization, YouTube oEmbed checks, and Super Admin action verification. Cloud Functions (`functions/`) remain un-deployed until Firebase Blaze billing is approved.

## Local Verification

```bash
npm install
npm run lint
npm run lint:rules
npm run build
```
