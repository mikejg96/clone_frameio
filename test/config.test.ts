import { env } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { app } from '../src/worker'

const origin = 'https://example.com'

describe('admin config', () => {
  it('returns the Drive root URL only to an authenticated admin', async () => {
    const response = await app.fetch(new Request(`${origin}/api/admin/config`), {
      ...env,
      GOOGLE_API_KEY: 'test-key',
      DRIVE_ROOT_FOLDER_ID: 'drive-root-123',
      DEV_ADMIN_BYPASS: 'true',
    })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ driveFolderUrl: 'https://drive.google.com/drive/folders/drive-root-123' })

    const unauthorized = await app.fetch(new Request(`${origin}/api/admin/config`), {
      ...env,
      GOOGLE_API_KEY: 'test-key',
      DRIVE_ROOT_FOLDER_ID: 'drive-root-123',
      DEV_ADMIN_BYPASS: undefined,
      ADMIN_PASSWORD: 'test-password',
    })
    expect(unauthorized.status).toBe(401)
  })
})
