import { createReadStream, existsSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { extname, join } from 'node:path'

const PREFIX = '/PoemTrace/'

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
}

/**
 * A static host like the one the app will be published on: in a subfolder, with everything else
 * missing and files that the browser may cache for a while.
 */
export async function serve(folder: string) {
  let served = folder
  const missing: string[] = []
  let unreachable = false
  let dropped = 0
  const server = createServer((request, response) => {
    if (unreachable) {
      dropped++
      request.socket.destroy()
      return
    }
    const path = new URL(request.url!, 'http://site').pathname
    const file = join(served, path.slice(PREFIX.length) || 'index.html')
    if (!path.startsWith(PREFIX) || !existsSync(file) || !statSync(file).isFile()) {
      missing.push(path)
      response.writeHead(404).end()
      return
    }
    response.writeHead(200, { 'Content-Type': TYPES[extname(file)]!, 'Cache-Control': 'max-age=600' })
    createReadStream(file).pipe(response)
  })
  await new Promise<void>((resolve) => server.listen(0, 'localhost', resolve))

  return {
    url: `http://localhost:${(server.address() as AddressInfo).port}${PREFIX}`,
    missing,
    /** While true, every request fails as without internet. */
    cut: (value: boolean) => void (unreachable = value),
    get dropped() {
      return dropped
    },
    /** From now on the files of another build are there. */
    publish: (next: string) => void (served = next),
    /** As good as no internet: nothing answers any more. */
    stop: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve())
        server.closeAllConnections()
      }),
  }
}
