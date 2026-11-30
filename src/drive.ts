const DRIVE_API = 'https://www.googleapis.com/drive/v3'
const CACHE_TTL_SECONDS = 60

export type Project = { id: string; name: string }
export type Video = { id: string; name: string; mimeType: string; size: number | null; durationMs: number | null; width: number | null; height: number | null; thumbnailUrl: string | null; modifiedTime: string }
export type DriveEnv = { DRIVE_ROOT_FOLDER_ID?: string; GOOGLE_API_KEY?: string }

export class DriveNotFoundError extends Error {
  constructor(message = 'Drive resource not found') { super(message); this.name = 'DriveNotFoundError' }
}

type GoogleFile = { id: string; name: string; mimeType?: string; size?: string; modifiedTime?: string; thumbnailLink?: string; videoMediaMetadata?: { durationMillis?: string; width?: number; height?: number }; parents?: string[]; trashed?: boolean }
type FilesResponse = { files?: GoogleFile[]; nextPageToken?: string }

let requestFetch: typeof fetch = (...args) => fetch(...args)
export function setDriveFetch(fetcher: typeof fetch): void { requestFetch = fetcher }

function driveQuery(params: Record<string, string>, apiKey: string): string {
  const query = new URLSearchParams(params)
  query.set('supportsAllDrives', 'true'); query.set('includeItemsFromAllDrives', 'true'); query.set('key', apiKey)
  return `${DRIVE_API}/files?${query}`
}

async function driveRequest<T>(env: DriveEnv, url: string): Promise<T> {
  const query = new URL(url)
  if (!env.GOOGLE_API_KEY) throw new Error('Google API key is not configured')
  query.searchParams.set('key', env.GOOGLE_API_KEY)
  const response = await requestFetch(query, { headers: { accept: 'application/json' } })
  if (response.status === 404) throw new DriveNotFoundError()
  if (!response.ok) throw new Error(`Google Drive request failed (${response.status})`)
  return await response.json() as T
}

async function cachedJson<T>(key: string, load: () => Promise<T>): Promise<T> {
  const cache = caches.default
  const request = new Request(`https://frameio-clone.invalid/__drive-cache/${encodeURIComponent(key)}`)
  const hit = await cache.match(request)
  if (hit) return await hit.json() as T
  const value = await load()
  await cache.put(request, new Response(JSON.stringify(value), { headers: { 'content-type': 'application/json', 'cache-control': `max-age=${CACHE_TTL_SECONDS}` } }))
  return value
}

function configuredRoot(env: DriveEnv): string {
  if (!env.DRIVE_ROOT_FOLDER_ID || env.DRIVE_ROOT_FOLDER_ID.startsWith('REPLACE_WITH_')) throw new Error('Google Drive root folder is not configured')
  if (!env.GOOGLE_API_KEY) throw new Error('Google API key is not configured')
  return env.DRIVE_ROOT_FOLDER_ID
}

export async function listProjects(env: DriveEnv): Promise<Project[]> {
  const root = configuredRoot(env)
  return cachedJson(`projects:${root}`, async () => {
    const files: GoogleFile[] = []; let pageToken: string | undefined
    do {
      const data = await driveRequest<FilesResponse>(env, driveQuery({ q: `'${root}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`, orderBy: 'name', pageSize: '1000', fields: 'nextPageToken,files(id,name)', ...(pageToken ? { pageToken } : {}) }, env.GOOGLE_API_KEY!))
      files.push(...(data.files ?? [])); pageToken = data.nextPageToken
    } while (pageToken)
    return files.map(({ id, name }) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name))
  })
}

const DRIVE_ID = /^[A-Za-z0-9_-]+$/

async function assertDirectChild(env: DriveEnv, folderId: string, root: string): Promise<void> {
  if (!DRIVE_ID.test(folderId)) throw new DriveNotFoundError('Invalid Drive id')
  const data = await driveRequest<GoogleFile>(env, `${DRIVE_API}/files/${encodeURIComponent(folderId)}?${new URLSearchParams({ fields: 'id,parents,mimeType,trashed', supportsAllDrives: 'true', includeItemsFromAllDrives: 'true' })}`)
  if (data.trashed || data.mimeType !== 'application/vnd.google-apps.folder' || !data.parents?.includes(root)) throw new DriveNotFoundError('Folder is not a direct child of the configured root')
}

export async function listVideos(env: DriveEnv, folderId: string): Promise<Video[]> {
  const root = configuredRoot(env); await assertDirectChild(env, folderId, root)
  return cachedJson(`videos:${root}:${folderId}`, async () => {
    const files: GoogleFile[] = []; let pageToken: string | undefined
    do {
      const data = await driveRequest<FilesResponse>(env, driveQuery({ q: `'${folderId}' in parents and mimeType contains 'video/' and trashed = false`, orderBy: 'name', pageSize: '1000', fields: 'nextPageToken,files(id,name,mimeType,size,modifiedTime,thumbnailLink,videoMediaMetadata(durationMillis,width,height))', ...(pageToken ? { pageToken } : {}) }, env.GOOGLE_API_KEY!))
      files.push(...(data.files ?? [])); pageToken = data.nextPageToken
    } while (pageToken)
    return files.map((file) => ({ id: file.id, name: file.name, mimeType: file.mimeType ?? 'application/octet-stream', size: file.size ? Number(file.size) : null, durationMs: file.videoMediaMetadata?.durationMillis ? Number(file.videoMediaMetadata.durationMillis) : null, width: file.videoMediaMetadata?.width ?? null, height: file.videoMediaMetadata?.height ?? null, thumbnailUrl: file.thumbnailLink ?? null, modifiedTime: file.modifiedTime ?? '' }))
  })
}
