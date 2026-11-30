import { Hono } from 'hono'

const app = new Hono<{ Bindings: Env }>().basePath('/api')

app.get('/health', async (c) => {
  try {
    await c.env.DB.prepare('SELECT 1').first()
    return c.json({ ok: true, db: true })
  } catch {
    return c.json({ ok: false, db: false }, 503)
  }
})

export default app
