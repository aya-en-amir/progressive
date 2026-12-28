#  progressive | Personalized Goals Tracker

A self-hosted weekly goals tracker. Once a week you fill in an entry slip, while the app turns your history into charts so you can see progress over months and years. Built for self-hosting.

## Overview

The app tracks three kinds of goals, each with a start and end year:

- **Daily habits** (yes/no per day) with a target number of days per week.
- **Quantity goals** (a weekly average, such as steps or minutes) shown as a chart for visual tracking.
- **Milestones** (one-off goals): a weekly status with a description and next steps for accountability.

## Structure

    Browser (React, Vite)  ──HTTPS + login token──▶  Backend (FastAPI)  ──SQL──▶  Postgres (Supabase)
            │                                              │
            └──── sign in ────▶ Supabase Auth ◀── checks the token's signature and that you are the owner

- `frontend/` React app. Charts are drawn with Recharts.
- `backend/` FastAPI app. Every route requires a valid login token.
- `db/schema.sql` the database tables.

## Setup, in order

You need: Python 3.11+ (developed on 3.13), Node 20+ (Vite 7 needs 20.19 or newer), and a free [Supabase](https://supabase.com) account.

### 1. Create the database

1. Create a Supabase project.
2. Open **SQL Editor**, paste in all of `db/schema.sql`, and run it.

### 2. Create your login 

1. **Authentication → Users → Add user**: create your account with an email and password.
2. Copy that user's id (the long UUID in the users list). This is your `OWNER_USER_ID`.
3. **Authentication → Sign In / Providers**: turn **off** "Allow new users to sign up". This step is redundant as a precaution.

### 3. Collect your settings

From the Supabase dashboard:

- **Project Settings → API:** the project URL, and the public "anon" or "publishable" key.
- **Connect → Session pooler:** the connection string (fill in your database password). Use the *session pooler* string, not the "direct connection" one: the direct one only works over IPv6, which many hosts don't have.

### 4. Backend settings

Create  `.env` in the project root; copy `.env.example` and fill it in:

    SUPABASE_URI=...        # the session pooler string; keep it secret
    SUPABASE_URL=https://<your-project>.supabase.co
    OWNER_USER_ID=...       # the user id from step 2
    APP_ENV=local           # local only: turns on the /docs pages

### 5. Frontend settings

Create `frontend/.env.local`. Copy `frontend/.env.example`:

    VITE_SUPABASE_URL=https://<your-project>.supabase.co
    VITE_SUPABASE_ANON_KEY=...   # the PUBLIC key only

## Running it locally

Backend:

    python3 -m venv .venv
    source .venv/bin/activate
    pip install -r requirements.txt
    uvicorn backend.main:app --reload

It listens on http://127.0.0.1:8000. With `APP_ENV=local`, the interactive API docs are at http://127.0.0.1:8000/docs.

Frontend:

    cd frontend
    npm install
    npm run dev

Open http://localhost:5173 and sign in with the account from step 2. The backend allows this address by default.

The login page also has a **Preview** button. It runs the whole app in the browser against sample data, with no backend and no login.

## Settings reference

| Setting | Goes in | Required | What it is and where to find it | Secret? |
|---|---|---|---|---|
| `SUPABASE_URI` | backend | yes | Database connection string: Connect → Session pooler. | **Yes**, backend only |
| `SUPABASE_URL` | backend | yes | `https://<project>.supabase.co`: Project Settings → API. | no |
| `OWNER_USER_ID` | backend | yes | Your user id: Authentication → Users. | no |
| `CORS_ORIGINS` | backend | online only | Your frontend's address, no trailing slash; several can be comma-separated. Defaults to `http://localhost:5173,http://127.0.0.1:5173`. | no |
| `APP_ENV` | backend | no | `local` turns on the API docs pages. Leave unset online. | no |
| `ENV_FILE` | backend | no | Use another settings file, e.g. `.env.dev`. | no |
| `VITE_SUPABASE_URL` | frontend | yes | Same as `SUPABASE_URL`. | no |
| `VITE_SUPABASE_ANON_KEY` | frontend | yes | The public key. Never put a secret key here. | no |
| `VITE_API_URL` | frontend | online only | Your backend's address. Defaults to `http://127.0.0.1:8000`. | no |

Locally these go in the `.env` files; online they go in providers' settings pages. Anything starting with `VITE_` is visible to anyone who opens the site, and is baked in when the frontend is **built**, so changing one means redeploying the frontend.

## Tests

Frontend (no database needed):

    cd frontend
    npm test

Backend: the tests that touch a database need a **throwaway local Postgres**. They erase and rebuild its tables, so the settings guard only accepts a local address with `test` in the database name. Never direct it at Supabase.

    pip install -r requirements.txt
    pytest                                                              # database tests are skipped
    TEST_DATABASE_URI=postgresql://you@localhost:5432/goals_test pytest # all tests

## Deploying online (optional)

Backend on [Render](https://render.com), frontend on [Vercel](https://vercel.com), database and login stay on Supabase. Both hosts deploy from a GitHub repository, so push this project to one first. These steps follow the providers' dashboards as I know them; if a screen has changed, the settings named here are what matter.

### Backend on Render

1. **New → Web Service**, connect your repository.
2. Runtime **Python**. Build command: `pip install -r requirements.txt`. Start command: `uvicorn backend.main:app --host 0.0.0.0 --port $PORT`.
3. Environment variables: `SUPABASE_URI` (the session pooler string), `SUPABASE_URL`, `OWNER_USER_ID`. If the build complains about the Python version, add `PYTHON_VERSION` (for example `3.13.5`).
4. Do **not** set `APP_ENV` (the API docs stay off).
5. Deploy. Note the address Render gives you, like `https://your-app.onrender.com`.

The free plan sleeps when idle, so the first request after a pause can take about a minute.

### Frontend on Vercel

1. **Add New → Project**, import the same repository.
2. Set **Root Directory** to `frontend`. Vercel detects Vite: build command `npm run build`, output directory `dist`.
3. Environment variables: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, and `VITE_API_URL` set to your Render address (no trailing slash).
4. Deploy. Note the address Vercel gives you, like `https://your-app.vercel.app`.

### Connect them

Back in Render, add `CORS_ORIGINS` set to your Vercel address exactly (`https://your-app.vercel.app`, no trailing slash, no path) and let it redeploy. Without this the browser blocks every request from the frontend. If you later add a custom domain, add it to `CORS_ORIGINS` too (comma-separated).

Then open the Vercel address and sign in.

## Security notes

- Every backend route requires a Supabase login token, checked against Supabase's public signing keys, and the token's user must be `OWNER_USER_ID`.
- If the login settings are missing the backend refuses to start.
- The database tables have RLS enabled. Only the backend which connects directly with `SUPABASE_URI`, can access them.
- Keep `SUPABASE_URI` (and any secret/service key) out of the frontend and out of git. 
- CORS allows only the addresses in `CORS_ORIGINS`, never `*`.
- Turn off sign-ups in Supabase (setup step 2).

## Common errors

| What you see | Likely cause |
|---|---|
| "Missing settings: VITE_…" on the page | `frontend/.env.local` (or Vercel's variables) is missing a value. Restart the dev server or redeploy. |
| Backend won't start: "Missing required settings" | `SUPABASE_URL` or `OWNER_USER_ID` not set. |
| "Could not reach the server. Is the backend running?" | Backend not running, wrong `VITE_API_URL`, or a CORS mismatch (check the browser console for a CORS message and compare `CORS_ORIGINS` with the site's exact address). |
| "This account is not allowed to use this app" | You signed in with an account whose id isn't `OWNER_USER_ID`. |
| Signed out right after signing in | The backend couldn't verify the token: check `SUPABASE_URL` is for the same project the frontend signs in to. |
| Database errors online but not locally | `SUPABASE_URI` is the "direct" string. Use the session pooler string. |
| Everything is slow on the first load online | The free Render plan was asleep. |
