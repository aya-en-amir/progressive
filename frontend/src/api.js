// Every call to the backend goes through here, so the login token is always
// attached and the 401 / 403 rules live in one place.
import { ApiError } from './apiError.js'
import { demoRequest, isDemo } from './demo.js'
import { supabase } from './supabase.js'

export { ApiError }

const API_URL = (import.meta.env.VITE_API_URL || 'http://127.0.0.1:8000').replace(/\/$/, '')

function describe(detail) {
  if (typeof detail === 'string') return detail
  if (detail) return JSON.stringify(detail)
  return 'Something went wrong'
}

export async function api(path, { method = 'GET', body } = {}) {
  // Preview mode: answered in the browser from sample data; no network, no login.
  if (isDemo()) return demoRequest(path, { method, body })

  const { data } = await supabase.auth.getSession()
  const token = data?.session?.access_token

  const headers = {}
  if (token) headers.Authorization = `Bearer ${token}`
  if (body !== undefined) headers['Content-Type'] = 'application/json'

  let response
  try {
    response = await fetch(`${API_URL}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApiError(0, 'Could not reach the server. Is the backend running?')
  }

  if (response.status === 401) {
    // Session missing or expired. Clear it on this device only (no network
    // needed); the app then shows the login page. Unsaved input is lost.
    await supabase.auth.signOut({ scope: 'local' })
    throw new ApiError(401, 'Not signed in')
  }
  if (response.status === 403) {
    // A real login, but not the owner's. Signing in again would not help.
    throw new ApiError(403, 'This account is not allowed to use this app.')
  }
  if (!response.ok) {
    let detail
    try {
      detail = (await response.json()).detail
    } catch {
      /* not JSON */
    }
    throw new ApiError(response.status, describe(detail))
  }
  if (response.status === 204) return null // nothing to read (e.g. a delete)
  return response.json()
}
