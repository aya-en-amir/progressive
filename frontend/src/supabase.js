// The browser's connection to Supabase Auth (login only).
//
// Only variables starting with VITE_ reach the browser, and everything that
// does is visible to anyone who opens the page. So only the PUBLIC key and the
// project address belong here: never SUPABASE_URI or a secret key.
import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_ANON_KEY

export const missingSettings = [
  !url && 'VITE_SUPABASE_URL',
  !key && 'VITE_SUPABASE_ANON_KEY',
].filter(Boolean)

export const supabase =
  missingSettings.length === 0
    ? createClient(url, key, {
        // Keep the session in the browser and renew the access token in the
        // background, so you stay signed in across restarts.
        auth: { persistSession: true, autoRefreshToken: true },
      })
    : null
