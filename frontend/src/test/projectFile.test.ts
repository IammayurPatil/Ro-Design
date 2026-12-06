import { describe, expect, it } from 'vitest'
import { decodeProject, encodeProject } from '../utils/projectFile'

const SAMPLE = { project: { name: 'seawater_35k' }, water: { ions: { Na: 10760 } } }
const toBuf = (u: Uint8Array) => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer

describe('project file (.rodx)', () => {
  it('round-trips a project', async () => {
    expect(await decodeProject(toBuf(await encodeProject(SAMPLE)))).toEqual(SAMPLE)
  })

  it('is binary, not readable text or JSON', async () => {
    const bytes = await encodeProject(SAMPLE)
    expect(new TextDecoder().decode(bytes)).not.toContain('seawater_35k')
    expect(bytes[0]).not.toBe(0x7b)
  })

  it('rejects a modified file', async () => {
    const bytes = await encodeProject(SAMPLE)
    bytes[bytes.length - 3] ^= 0xff
    await expect(decodeProject(toBuf(bytes))).rejects.toThrow(/damaged/)
  })

  it('rejects a file that is not a project file', async () => {
    await expect(decodeProject(new TextEncoder().encode('hello world, not a project at all').buffer as ArrayBuffer)).rejects.toThrow(/not an RO Design/)
  })

  it('still opens an older plain-JSON project', async () => {
    expect(await decodeProject(new TextEncoder().encode(JSON.stringify(SAMPLE)).buffer as ArrayBuffer)).toEqual(SAMPLE)
  })
})
