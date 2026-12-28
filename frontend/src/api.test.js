import { beforeEach, describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({ getSession: vi.fn(), signOut: vi.fn() }))
vi.mock('./supabase.js', () => ({ supabase: { auth } }))

import { api, ApiError } from './api.js'
import { startDemo, stopDemo } from './demo.js'

function reply(status, body) {
  return { status, ok: status >= 200 && status < 300, json: async () => body }
}

beforeEach(() => {
  vi.restoreAllMocks()
  auth.getSession.mockReset().mockResolvedValue({ data: { session: { access_token: 'tok-123' } } })
  auth.signOut.mockReset().mockResolvedValue({})
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(reply(200, [{ id: 1 }])))
})

describe('api()', () => {
  it('a 204 (delete) answer returns null instead of failing to read JSON', async () => {
    fetch.mockResolvedValue({ status: 204, ok: true, json: async () => { throw new SyntaxError('no body') } })
    await expect(api('/goals/1', { method: 'DELETE' })).resolves.toBeNull()
  })

  it('in preview mode it answers from sample data: no network, no login', async () => {
    startDemo(new Date(2026, 11, 28))
    try {
      const goals = await api('/goals')
      expect(goals.length).toBeGreaterThan(5)
      expect(fetch).not.toHaveBeenCalled()
      expect(auth.getSession).not.toHaveBeenCalled()
    } finally {
      stopDemo()
    }
    await api('/goals') // back to the real thing
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('sends the login token as a Bearer header and returns the JSON', async () => {
    const result = await api('/goals')
    expect(result).toEqual([{ id: 1 }])
    const [url, options] = fetch.mock.calls[0]
    expect(url).toBe('http://127.0.0.1:8000/goals')
    expect(options.method).toBe('GET')
    expect(options.headers.Authorization).toBe('Bearer tok-123')
  })

  it('sends no Authorization header when there is no session', async () => {
    auth.getSession.mockResolvedValue({ data: { session: null } })
    await api('/goals')
    expect(fetch.mock.calls[0][1].headers.Authorization).toBeUndefined()
  })

  it('sends a JSON body with the right headers and method', async () => {
    await api('/entries/2026-12-07', { method: 'PATCH', body: { goals: { 1: null } } })
    const [, options] = fetch.mock.calls[0]
    expect(options.method).toBe('PATCH')
    expect(options.headers['Content-Type']).toBe('application/json')
    expect(JSON.parse(options.body)).toEqual({ goals: { 1: null } })
  })

  it('on 401 clears the session on this device only, and throws', async () => {
    fetch.mockResolvedValue(reply(401, { detail: 'Not signed in' }))
    await expect(api('/goals')).rejects.toMatchObject({ name: 'ApiError', status: 401 })
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
  })

  it('on 403 throws "not allowed" and does NOT sign out', async () => {
    fetch.mockResolvedValue(reply(403, { detail: 'Not allowed' }))
    await expect(api('/goals')).rejects.toMatchObject({ status: 403 })
    expect(auth.signOut).not.toHaveBeenCalled()
  })

  it('reports an unreachable server as status 0', async () => {
    fetch.mockRejectedValue(new TypeError('Failed to fetch'))
    const error = await api('/goals').catch((e) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect(error.status).toBe(0)
    expect(error.message).toMatch(/backend running/i)
  })

  it('uses the server detail text for other errors', async () => {
    fetch.mockResolvedValue(reply(404, { detail: 'Goal not found' }))
    await expect(api('/goals/9')).rejects.toMatchObject({ status: 404, message: 'Goal not found' })
  })

  it('copes with an error body that is not JSON', async () => {
    fetch.mockResolvedValue({ status: 500, ok: false, json: async () => { throw new Error('x') } })
    await expect(api('/goals')).rejects.toMatchObject({ status: 500 })
  })
})
