# GymOS Web

Separate web client for the GymOS pilot. It connects to the existing Supabase project used by the Expo mobile app.

## Stack
- React + TypeScript + Vite
- Supabase Auth and Data API
- GitHub Pages deployment workflow

## Run locally
```bash
npm install
cp .env.example .env.local
npm run dev
```

The project URL and publishable key are public client configuration. Never add a Supabase service-role or secret key to this repository.

## Access
Sign in with an existing GymOS owner/manager/staff account. The dashboard uses the existing `organization_users` assignments and relies on the existing Supabase RLS policies. It does not create or modify database tables.

## Deployment
The included GitHub Actions workflow builds the Vite site and publishes it to GitHub Pages at `https://omarrafee.github.io/web/`. Enable GitHub Pages with **GitHub Actions** as the build and deployment source in repository Settings → Pages. If GitHub Pages is unavailable for this private repository on the current GitHub plan, make the repository public or use a GitHub plan that supports Pages for private repositories.

The database is not seeded by this web app. Empty tables display empty states rather than fake data.