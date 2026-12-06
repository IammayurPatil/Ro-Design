/**
 * Project file format (.rodx).
 *
 * Layout:  "RODX" | version (1 byte) | flags (1 byte) | IV (12 bytes) | AES-256-GCM ciphertext (+ 16-byte tag)
 * The payload is the project JSON, gzip-compressed when the browser supports it (flag bit 0).
 *
 * The file is binary and encrypted, so it cannot be read or edited in a text editor or opened by another
 * application, and any change to the bytes makes it fail to open (GCM authentication).
 * Note: the key is built into the program (it has to be, to open files offline), so this keeps files private
 * from other tools and casual editing, but it is not protection against someone who reverse-engineers the program.
 */
export const PROJECT_EXT = 'rodx'

const MAGIC = [0x52, 0x4f, 0x44, 0x58] // "RODX"
const VERSION = 1
const HEADER_LEN = 4 + 1 + 1 + 12
const FLAG_GZIP = 1
const KEY_SEED = 'ro-design/project-file/v1/6f3a9c1e-water-membrane-seed'

async function key(): Promise<CryptoKey> {
  if (!globalThis.crypto?.subtle) throw new Error('This browser cannot encrypt project files (it needs https or localhost).')
  const raw = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(KEY_SEED))
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt'])
}

async function pipe(data: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const source = new ReadableStream<Uint8Array>({ start(c) { c.enqueue(data); c.close() } })
  const reader = source.pipeThrough(stream as unknown as ReadableWritablePair<Uint8Array, Uint8Array>).getReader()
  const chunks: Uint8Array[] = []
  for (let r = await reader.read(); !r.done; r = await reader.read()) chunks.push(r.value)
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0))
  let at = 0
  for (const c of chunks) { out.set(c, at); at += c.length }
  return out
}

const canGzip = () => typeof CompressionStream !== 'undefined' && typeof DecompressionStream !== 'undefined' && typeof ReadableStream !== 'undefined'

export async function encodeProject(project: unknown): Promise<Uint8Array> {
  let body: Uint8Array = new TextEncoder().encode(JSON.stringify(project))
  let flags = 0
  if (canGzip()) {
    body = await pipe(body, new CompressionStream('gzip'))
    flags |= FLAG_GZIP
  }
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const header = new Uint8Array([...MAGIC, VERSION, flags])
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: header }, await key(), body))
  const out = new Uint8Array(HEADER_LEN + ct.length)
  out.set(header, 0)
  out.set(iv, 6)
  out.set(ct, HEADER_LEN)
  return out
}

/** Reads a .rodx file. Older plain-JSON project files are still accepted so earlier saves are not lost. */
export async function decodeProject(buf: ArrayBuffer): Promise<unknown> {
  const data = new Uint8Array(buf)
  if (data[0] === 0x7b /* "{" */) return JSON.parse(new TextDecoder().decode(data))
  if (data.length < HEADER_LEN + 16 || MAGIC.some((b, i) => data[i] !== b)) {
    throw new Error('This is not an RO Design project file.')
  }
  if (data[4] !== VERSION) throw new Error('This project file was made by a newer version of the program.')
  const flags = data[5]
  let body: Uint8Array
  try {
    body = new Uint8Array(await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: data.slice(6, HEADER_LEN), additionalData: data.slice(0, 6) }, await key(), data.slice(HEADER_LEN)))
  } catch {
    throw new Error('The project file is damaged or was modified.')
  }
  if (flags & FLAG_GZIP) body = await pipe(body, new DecompressionStream('gzip'))
  return JSON.parse(new TextDecoder().decode(body))
}
