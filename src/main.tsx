import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import './styles.css'

type Health = { ok: boolean; db: boolean }

function App() {
  const [health, setHealth] = useState<Health | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    fetch('/api/health')
      .then(async (response) => {
        if (!response.ok) throw new Error(`Health check failed (${response.status})`)
        return response.json() as Promise<Health>
      })
      .then(setHealth)
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Health check failed'))
  }, [])

  return (
    <main>
      <h1>Frame.io Clone</h1>
      <p>Video review, built on Cloudflare Workers.</p>
      <section aria-live="polite">
        <strong>API health:</strong>{' '}
        {health ? JSON.stringify(health) : error ? error : 'Checking…'}
      </section>
    </main>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
