/** Lets an installed ShareCut appear in the phone's share menu. Safari does not support this and simply skips it. */
export function acceptShares() {
  if ('serviceWorker' in navigator && import.meta.env.PROD) void navigator.serviceWorker.register('/sw.js').catch(() => {})
}

/** Takes whatever was shared off the shelf. Nothing stays behind. `undefined` means nothing was shared. */
export async function takeShared(): Promise<Blob[] | undefined> {
  if (!new URLSearchParams(location.search).has('shared')) return
  const failure = new URLSearchParams(location.search).get('shared')
  history.replaceState(null, '', '/')
  if (!('caches' in window)) return []
  if (failure !== '1') {
    await caches.delete('shared')
    if (failure === 'too-many') throw new Error('Choose up to 10 files. No files were opened.')
    return []
  }
  const shelf = await caches.open('shared')
  const found = await Promise.all((await shelf.keys()).map(async (k) => (await shelf.match(k))?.blob()))
  await caches.delete('shared')
  return found.filter((b) => b !== undefined)
}
