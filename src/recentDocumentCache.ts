import type { OpenDocument } from './documentState'

const DB_NAME = 'mdv-recent-cache'
const STORE_NAME = 'documents'
const DB_VERSION = 1

/**
 * Only documents IndexedDB refused (private windows, full disk). Everything
 * else is read back from disk when it is opened, so that a library of large
 * files does not sit in memory.
 */
const unsaved = new Map<string, OpenDocument>()

let database: Promise<IDBDatabase> | null = null

function openDb(): Promise<IDBDatabase> {
  database ??= connect().catch((error: unknown) => {
    database = null
    throw error
  })
  return database
}

function connect(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION)
    request.onerror = () => reject(request.error ?? new Error('IndexedDB open failed'))
    request.onsuccess = () => {
      const db = request.result
      db.onclose = () => {
        database = null
      }
      db.onversionchange = () => {
        db.close()
        database = null
      }
      resolve(db)
    }
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME)
      }
    }
  })
}

function withStore<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, mode)
        const store = tx.objectStore(STORE_NAME)
        const request = run(store)
        let result: T

        request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'))
        request.onsuccess = () => {
          result = request.result as T
        }
        tx.oncomplete = () => resolve(result)
        tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'))
        tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'))
      }),
  )
}

export async function cacheRecentDocument(docKey: string, doc: OpenDocument) {
  try {
    await withStore('readwrite', (store) => store.put(doc, docKey))
    unsaved.delete(docKey)
  } catch {
    unsaved.set(docKey, doc)
  }
}

export async function loadCachedRecentDocument(docKey: string): Promise<OpenDocument | null> {
  const kept = unsaved.get(docKey)
  if (kept) {
    return kept
  }

  try {
    const doc = await withStore<OpenDocument | undefined>('readonly', (store) =>
      store.get(docKey),
    )
    return doc ?? null
  } catch {
    return null
  }
}

export async function pruneRecentDocumentCache(validDocKeys: string[]) {
  const keep = new Set(validDocKeys)

  for (const key of unsaved.keys()) {
    if (!keep.has(key)) {
      unsaved.delete(key)
    }
  }

  try {
    const db = await openDb()
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite')
      const store = tx.objectStore(STORE_NAME)
      const request = store.openCursor()

      request.onerror = () => reject(request.error ?? new Error('IndexedDB cursor failed'))
      request.onsuccess = () => {
        const cursor = request.result
        if (!cursor) {
          return
        }

        if (!keep.has(String(cursor.key))) {
          cursor.delete()
        }
        cursor.continue()
      }
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'))
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'))
    })
  } catch {
    // ignore prune errors
  }
}
