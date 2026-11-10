import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  ApiError,
  UNAUTHORIZED_EVENT,
  api,
  clearApiToken,
  setApiToken,
} from './client'

describe('API client', () => {
  afterEach(() => {
    clearApiToken()
    vi.unstubAllGlobals()
  })

  it('sends the API token and parses JSON', async () => {
    setApiToken('test-token')
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ orders: [], count: 0 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
    vi.stubGlobal('fetch', fetchMock)

    await api.getOrders()

    const request = fetchMock.mock.calls[0]
    expect((request[1].headers as Headers).get('X-API-Key')).toBe('test-token')
  })

  it('clears the token and emits an auth event on 401', async () => {
    setApiToken('expired-token')
    const listener = vi.fn()
    window.addEventListener(UNAUTHORIZED_EVENT, listener)
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ detail: 'Unauthorized' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    )

    await expect(api.getSummary()).rejects.toBeInstanceOf(ApiError)
    expect(listener).toHaveBeenCalled()
    expect(window.sessionStorage.getItem('aurelius_api_token')).toBeNull()
    window.removeEventListener(UNAUTHORIZED_EVENT, listener)
  })

  it('returns a friendly network error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')))
    await expect(api.getSummary()).rejects.toMatchObject({
      status: 0,
      message: expect.stringContaining('Cannot reach the trading backend'),
    })
  })
})
