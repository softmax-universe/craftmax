import { randomUUID } from 'node:crypto'
import { linkSync, lstatSync, renameSync, rmSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

export function archiveWireLog(wireLogPath) {
  const cursor = `${wireLogPath}.traces.cursor.json`
  const oldLog = lstatSync(wireLogPath, { throwIfNoEntry: false })
  if (oldLog) {
    if (!oldLog.isFile()) throw new Error('CRAFTMAX_WIRE_LOG must be a regular file')
    const archive = `${wireLogPath}.prev-${Date.now()}-${randomUUID().slice(0, 8)}`
    // Keep the old cursor reachable at both names until the log has moved.
    // A restart between file operations can still resume the correct prefix.
    try {
      linkSync(cursor, `${archive}.traces.cursor.json`)
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
    renameSync(wireLogPath, archive)
  }
  rmSync(cursor, { force: true })
}

export async function recoverArchivedWireLogs({ wireLogPath, createShipper, onError, signal, pollMs = 1000 }) {
  const dir = dirname(wireLogPath)
  const prefix = `${basename(wireLogPath)}.prev-`
  let pending = (await readdir(dir, { withFileTypes: true }))
    .filter(entry => entry.isFile() && entry.name.startsWith(prefix) && /^\d+-[a-f0-9]{8}$/.test(entry.name.slice(prefix.length)))
    .map(entry => entry.name)
    .sort()
  while (pending.length && !signal.aborted) {
    const retry = []
    for (const name of pending) {
      if (signal.aborted) return
      try {
        const shipper = createShipper(join(dir, name))
        const result = await shipper.shipOnce({
          maxChunks: 1,
          signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
        })
        if (result.complete) continue
      } catch (error) {
        if (signal.aborted) return
        onError(error, 'archive recovery')
      }
      retry.push(name)
    }
    pending = retry
    if (!pending.length || signal.aborted) return
    try {
      await delay(pollMs, undefined, { signal })
    } catch (error) {
      if (!signal.aborted) throw error
    }
  }
}
