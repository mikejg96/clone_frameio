const DRIVE_API = 'https://www.googleapis.com/drive/v3'
const CACHE_TTL_SECONDS = 60

export type Project = { id: string; name: string }
export type Video = { id: string; name: string; mimeType: string; size: number | null; durationMs: number | null; width: number | null; height: number | null; thumbnailUrl: string | null; modifiedTime: string }
export type DriveEnv = { DRIVE_ROOT_FOLDER_ID?: string; GOOGLE_API_KEY?: string }

export class DriveNotFoundError extends Error {
  constructor(message = 'Drive resource not found') { super(message); this.name = 'DriveNotFoundError' }
}

type GoogleFile = { id: string; name: string; mimeType?: string; size?: string; modifiedTime?: string; thumbnailLink?: string; videoMediaMetadata?: { durationMillis?: string; width?: number; height?: number }; trashed?: boolean }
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
  const request = new Request(`https://reel-cache.invalid/__drive-cache/${encodeURIComponent(key)}`)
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

async function assertProjectInRoot(env: DriveEnv, projectId: string): Promise<Project> {
  if (!DRIVE_ID.test(projectId)) throw new DriveNotFoundError('Invalid Drive id')
  const project = (await listProjects(env)).find((item) => item.id === projectId)
  if (!project) throw new DriveNotFoundError('Project is outside the configured root')
  return project
}

export type VideoIdentity = { id: string; name: string; mimeType: string; projectId: string }

export async function assertVideoInRoot(env: DriveEnv, projectId: string, fileId: string): Promise<VideoIdentity> {
  const root = configuredRoot(env)
  await assertProjectInRoot(env, projectId)
  if (!DRIVE_ID.test(fileId)) throw new DriveNotFoundError('Invalid Drive id')
  return cachedJson(`video-identity:${root}:${projectId}:${fileId}`, async () => {
    const video = (await listVideos(env, projectId)).find((item) => item.id === fileId)
    if (!video) throw new DriveNotFoundError('Video is not in the configured project')
    return { id: video.id, name: video.name, mimeType: video.mimeType, projectId }
  })
}

const STREAM_HEADERS = ['content-type', 'content-length', 'content-range', 'accept-ranges', 'etag', 'last-modified']

export async function streamVideo(env: DriveEnv, projectId: string, fileId: string, request: Request): Promise<Response> {
  await assertVideoInRoot(env, projectId, fileId)
  const url = new URL(`${DRIVE_API}/files/${encodeURIComponent(fileId)}`)
  url.searchParams.set('alt', 'media'); url.searchParams.set('supportsAllDrives', 'true'); url.searchParams.set('key', env.GOOGLE_API_KEY!)
  const headers = new Headers()
  for (const name of ['range', 'if-range', 'if-none-match']) {
    const value = request.headers.get(name)
    if (value) headers.set(name, value)
  }
  const upstream = await requestFetch(url, { method: request.method, headers })
  if (!upstream.ok && ![304, 416].includes(upstream.status)) throw new Error(`Google Drive stream failed (${upstream.status})`)
  const responseHeaders = new Headers()
  for (const name of STREAM_HEADERS) {
    const value = upstream.headers.get(name)
    if (value) responseHeaders.set(name, value)
  }
  responseHeaders.set('cache-control', 'private, max-age=86400')
  if (!responseHeaders.has('accept-ranges')) responseHeaders.set('accept-ranges', 'bytes')
  return new Response(request.method === 'HEAD' ? null : upstream.body, { status: upstream.status, headers: responseHeaders })
}

export async function listVideos(env: DriveEnv, folderId: string): Promise<Video[]> {
  const root = configuredRoot(env); await assertProjectInRoot(env, folderId)
  return cachedJson(`videos:${root}:${folderId}`, async () => {
    const files: GoogleFile[] = []; let pageToken: string | undefined
    do {
      const data = await driveRequest<FilesResponse>(env, driveQuery({ q: `'${folderId}' in parents and mimeType contains 'video/' and trashed = false`, orderBy: 'name', pageSize: '1000', fields: 'nextPageToken,files(id,name,mimeType,size,modifiedTime,thumbnailLink,videoMediaMetadata(durationMillis,width,height))', ...(pageToken ? { pageToken } : {}) }, env.GOOGLE_API_KEY!))
      files.push(...(data.files ?? [])); pageToken = data.nextPageToken
    } while (pageToken)
    return files.map((file) => ({ id: file.id, name: file.name, mimeType: file.mimeType ?? 'application/octet-stream', size: file.size ? Number(file.size) : null, durationMs: file.videoMediaMetadata?.durationMillis ? Number(file.videoMediaMetadata.durationMillis) : null, width: file.videoMediaMetadata?.width ?? null, height: file.videoMediaMetadata?.height ?? null, thumbnailUrl: file.thumbnailLink ?? null, modifiedTime: file.modifiedTime ?? '' }))
  })
}
