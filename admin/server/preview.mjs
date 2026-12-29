import { createServer } from 'node:http'
import { readFile, realpath, rm, readdir } from 'node:fs/promises'
import { extname, join, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { inside } from './images.mjs'

export const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.wasm': 'application/wasm',
  '.ico': 'image/x-icon',
}

// Isolate the built site on a disposable origin. The frame cannot read the admin
// DOM, access its storage or send an authenticated request to the admin API.
export async function createPreviewHosts(stateDir, adminOrigin) {
  const active = new Map()
  const folder = inside(stateDir, 'releases')
  async function remove(dir) {
    if (!dir.startsWith(folder + '/') || !/^preview-[a-f\d-]{36}$/.test(dir.slice(folder.length + 1))) return
    await rm(dir, { recursive: true, force: true })
  }
  for (const name of await readdir(folder).catch(() => [])) await remove(join(folder, name))
  async function close(id) {
    const p = active.get(id)
    if (!p) return
    active.delete(id)
    clearTimeout(p.timer)
    p.server.close()
    p.server.closeAllConnections()
    await remove(p.dir)
  }
  async function serve({ dir, route }, version) {
    const id = randomUUID(),
      token = randomUUID()
    const cookie = 'preview-' + id + '=' + token
    const server = createServer(async (req, res) => {
      const deny = () => {
        res.writeHead(404).end()
      }
      if (req.headers.host !== host || req.method !== 'GET') return deny()
      try {
        const url = new URL(req.url, origin)
        if (url.searchParams.get('access') === token) {
          res.setHeader('Set-Cookie', cookie + '; HttpOnly; SameSite=Strict; Path=/; Max-Age=3600')
        } else if (!req.headers.cookie?.split('; ').includes(cookie)) return deny()
        let path = decodeURIComponent(url.pathname)
        if (path.endsWith('/')) path += 'index.html'
        const file = resolve(dir, '.' + path)
        if (!file.startsWith(dir + '/') || (await realpath(file)) !== file) return deny()
        let body = await readFile(file)
        const type = extname(file)
        if (type === '.html') {
          const theme = url.searchParams.get('theme') === 'dark' ? 'dark' : 'light'
          body = body
            .toString()
            .replace(
              '<head>',
              '<head><script>localStorage.setItem("theme","' +
                theme +
                '");localStorage.removeItem("hue");history.replaceState({}, "", location.pathname)</script>'
            )
        }
        res.writeHead(200, {
          'Content-Type': mime[type] || 'application/octet-stream',
          'Referrer-Policy': 'no-referrer',
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'no-store',
          'Content-Security-Policy':
            "default-src 'self'; base-uri 'none'; object-src 'none'; form-action 'none'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data: blob:; frame-ancestors " +
            adminOrigin,
        })
        res.end(body)
      } catch {
        deny()
      }
    })
    await new Promise((ok, fail) => server.once('error', fail).listen(0, '127.0.0.1', ok))
    const host = '127.0.0.1:' + server.address().port,
      origin = 'http://' + host
    active.set(id, { dir, server, timer: setTimeout(() => close(id), 3600000).unref() })
    return { id, url: origin + '/?access=' + token, route, version }
  }
  return { serve, close, clear: () => Promise.all([...active.keys()].map(close)) }
}
