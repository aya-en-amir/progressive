import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mock = vi.hoisted(() => ({
  auth: {
    getSession: vi.fn(),
    onAuthStateChange: vi.fn(),
    signInWithPassword: vi.fn(),
    signOut: vi.fn(),
  },
  state: { missing: [] },
  notify: null, // set by onAuthStateChange: tells App the session changed
}))
vi.mock('./supabase.js', () => ({
  // Like the real module: no client at all when settings are missing.
  get supabase() {
    return mock.state.missing.length > 0 ? null : { auth: mock.auth }
  },
  get missingSettings() {
    return mock.state.missing
  },
}))

import App from './App.jsx'

const SESSION = { access_token: 'tok', user: { email: 'owner@example.com' } }
const GOALS = [
  { id: 1, name: 'Gym', type: 'binary_habit', status: 'active' },
  { id: 2, name: 'Run a 5k', type: 'milestone', status: 'paused' },
]

function reply(status, body) {
  return { status, ok: status >= 200 && status < 300, json: async () => body }
}

function signedIn(isSignedIn) {
  mock.auth.getSession.mockResolvedValue({ data: { session: isSignedIn ? SESSION : null } })
}

beforeEach(() => {
  mock.state.missing = []
  mock.notify = null
  mock.auth.getSession.mockReset()
  mock.auth.onAuthStateChange.mockReset().mockImplementation((callback) => {
    mock.notify = callback
    return { data: { subscription: { unsubscribe: vi.fn() } } }
  })
  mock.auth.signInWithPassword.mockReset()
  mock.auth.signOut.mockReset().mockImplementation(async () => {
    mock.notify?.('SIGNED_OUT', null) // like the real library: the session ends
    return {}
  })
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(reply(200, GOALS)))
})

describe('login gate', () => {
  it('shows the login page when signed out, and no goals', async () => {
    signedIn(false)
    render(<App />)
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeInTheDocument()
    expect(fetch).not.toHaveBeenCalled() // nothing is requested without a login
  })

  it('shows the chart section and who is signed in when signed in', async () => {
    signedIn(true)
    render(<App />)
    expect(await screen.findByRole('heading', { name: 'Progress' })).toBeInTheDocument()
    expect(screen.getByText(/owner@example.com/)).toBeInTheDocument()
    expect(await screen.findByText(/No quantity goals yet/)).toBeInTheDocument() // GOALS has none
  })

  it('says so when there are no goals at all', async () => {
    signedIn(true)
    fetch.mockResolvedValue(reply(200, []))
    render(<App />)
    expect(await screen.findByText(/No quantity goals yet/)).toBeInTheDocument()
  })

  it('names missing settings (never values) instead of a blank page', () => {
    mock.state.missing = ['VITE_SUPABASE_URL']
    render(<App />)
    expect(screen.getByRole('alert')).toHaveTextContent('VITE_SUPABASE_URL')
  })
})

describe('signing in and out', () => {
  it('signs in with the typed email and password and then shows the app', async () => {
    signedIn(false)
    mock.auth.signInWithPassword.mockImplementation(async () => {
      signedIn(true)
      mock.notify('SIGNED_IN', SESSION)
      return { error: null }
    })
    render(<App />)
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Email'), 'owner@example.com')
    await user.type(screen.getByLabelText('Password'), 'hunter2')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(mock.auth.signInWithPassword).toHaveBeenCalledWith({
      email: 'owner@example.com',
      password: 'hunter2',
    })
    expect(await screen.findByRole('heading', { name: 'Progress' })).toBeInTheDocument()
  })

  it('shows the sign-in error and stays on the login page', async () => {
    signedIn(false)
    mock.auth.signInWithPassword.mockResolvedValue({ error: { message: 'Invalid login credentials' } })
    render(<App />)
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Email'), 'a@b.com')
    await user.type(screen.getByLabelText('Password'), 'wrong')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Sign-in failed: Invalid login credentials')
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument()
  })

  it('the Sign out button ends the session and returns to the login page', async () => {
    signedIn(true)
    render(<App />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Sign out' }))
    expect(mock.auth.signOut).toHaveBeenCalled()
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeInTheDocument()
  })
})

describe('what the backend can answer', () => {
  it('401: clears the session and returns to the login page', async () => {
    signedIn(true)
    fetch.mockResolvedValue(reply(401, { detail: 'Not signed in' }))
    render(<App />)
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeInTheDocument()
    expect(mock.auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
  })

  it('403: explains the account is not allowed, keeps Sign out available', async () => {
    signedIn(true)
    fetch.mockResolvedValue(reply(403, { detail: 'Not allowed' }))
    render(<App />)
    expect((await screen.findAllByRole('alert'))[0]).toHaveTextContent(/not allowed/i)
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument()
    expect(mock.auth.signOut).not.toHaveBeenCalled() // logging in again would not help
  })

  it('unreachable server: says the backend may not be running', async () => {
    signedIn(true)
    fetch.mockRejectedValue(new TypeError('Failed to fetch'))
    render(<App />)
    await waitFor(() => expect(screen.getAllByRole('alert')[0]).toHaveTextContent(/backend running/i))
  })
})

describe('preview mode', () => {
  it('offers a preview on the login page, and runs it with no network and no login', async () => {
    signedIn(false)
    render(<App />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Preview' }))
    expect(await screen.findByRole('status')).toHaveTextContent(/Nothing is saved/)
    expect(await screen.findByRole('heading', { name: 'Progress' })).toBeInTheDocument()
    expect(await screen.findByText('Gym', { selector: '.habit-name' })).toBeInTheDocument()
    expect(fetch).not.toHaveBeenCalled()
    expect(mock.auth.signOut).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument()
  })

  it('Exit preview returns to the login page, and the real app is untouched', async () => {
    signedIn(false)
    render(<App />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Preview' }))
    await user.click(await screen.findByRole('button', { name: 'Exit preview' }))
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeInTheDocument()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('edits in preview work but never reach the network', async () => {
    signedIn(false)
    render(<App />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Preview' }))
    await user.click(await screen.findByRole('button', { name: 'Not now for Read 30 books' })) // the sample overdue goal
    const note = await screen.findByLabelText('General notes')
    await user.type(note, 'testing')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Saved.')).toBeInTheDocument()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('the preview button is not shown to a signed-in owner', async () => {
    signedIn(true)
    render(<App />)
    await screen.findByRole('heading', { name: 'Progress' })
    expect(screen.queryByRole('button', { name: 'Preview' })).not.toBeInTheDocument()
  })
})
