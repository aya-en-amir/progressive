import { useState } from 'react'
import { supabase } from './supabase.js'

export default function Login({ onPreview }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')
    setBusy(true)
    const { error: signInError } = await supabase.auth.signInWithPassword({ email, password })
    setBusy(false)
    // On success nothing else happens here: the session change is picked up
    // by App, which then shows the app instead of this page.
    if (signInError) setError(`Sign-in failed: ${signInError.message}`)
  }

  return (
    <main className="card">
      <h1>progressive</h1>
      <form onSubmit={handleSubmit}>
        <label>
          Email
          <input
            type="email"
            autoComplete="username"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </label>
        <label>
          Password
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </label>
        {error && <p role="alert" className="error">{error}</p>}
        <button type="submit" disabled={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
      {onPreview && (
        <div className="preview-offer">
          <p>Just looking?</p>
          <button type="button" onClick={onPreview}>Preview</button>
        </div>
      )}
    </main>
  )
}
