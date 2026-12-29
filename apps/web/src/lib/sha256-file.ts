import { sha256Hex } from '@ireport/core'

export async function hashFileSha256(file: File): Promise<{
  filename: string
  sizeBytes: number
  sha256: string
}> {
  const buf = await file.arrayBuffer()
  const sha256 = await sha256Hex(new Uint8Array(buf))
  return {
    filename: file.name,
    sizeBytes: file.size,
    sha256,
  }
}
