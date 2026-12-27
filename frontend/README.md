# Frontend

React app (Vite). Run the backend in one terminal and this in another.

Settings go in `frontend/.env.local` (already git-ignored). Only these, and only
public values, because anything starting with `VITE_` is visible in the browser:

    VITE_SUPABASE_URL=https://<your-project>.supabase.co
    VITE_SUPABASE_ANON_KEY=<the public/publishable key>
    VITE_API_URL=http://127.0.0.1:8000        # optional, this is the default

Never put `SUPABASE_URI` or a secret key here.

    npm install
    npm run dev      # http://localhost:5173 (the backend's CORS setting expects this)
    npm test
    npm run build
