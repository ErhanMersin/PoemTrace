import { openDB } from 'idb'

/** Opens the database as a later release would. Fails where an open connection would block it for ever. */
export function upgrade(name: string) {
  return new Promise<Awaited<ReturnType<typeof openDB>>>((resolve, reject) => {
    const blocked = () => setTimeout(() => reject(new Error('eski bağlantı yükseltmeyi durduruyor')), 200)
    openDB(name, 2, { blocked }).then(resolve, reject)
  })
}
