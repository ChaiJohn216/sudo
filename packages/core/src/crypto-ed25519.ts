import { bytesToHex, canonicalizeJson, hexToBytes } from './canonical.js'
import type { TombstoneSignable } from './types.js'

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i])
  }
  return btoa(binary)
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64.trim())
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i)
  }
  return out
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  return copy.buffer
}

export async function generateEd25519Keypair(): Promise<{
  publicKeyHex: string
  privateKeyPkcs8Base64: string
}> {
  const pair = (await globalThis.crypto.subtle.generateKey({ name: 'Ed25519' }, true, [
    'sign',
    'verify',
  ])) as CryptoKeyPair
  const rawPub = new Uint8Array(await globalThis.crypto.subtle.exportKey('raw', pair.publicKey))
  const pkcs8Priv = new Uint8Array(
    await globalThis.crypto.subtle.exportKey('pkcs8', pair.privateKey),
  )
  return {
    publicKeyHex: bytesToHex(rawPub),
    privateKeyPkcs8Base64: bytesToBase64(pkcs8Priv),
  }
}

export async function signTombstonePayload(
  payload: TombstoneSignable,
  privateKeyPkcs8Base64: string,
): Promise<string> {
  const keyBytes = base64ToBytes(privateKeyPkcs8Base64)
  const key = await globalThis.crypto.subtle.importKey(
    'pkcs8',
    toArrayBuffer(keyBytes),
    { name: 'Ed25519' },
    false,
    ['sign'],
  )
  const msg = new TextEncoder().encode(canonicalizeJson(payload))
  const sig = await globalThis.crypto.subtle.sign({ name: 'Ed25519' }, key, toArrayBuffer(msg))
  return bytesToHex(new Uint8Array(sig))
}

export async function verifyTombstoneSignature(
  payload: TombstoneSignable,
  signatureHex: string,
  publicKeyHex: string,
): Promise<boolean> {
  try {
    const pubBytes = hexToBytes(publicKeyHex)
    const sigBytes = hexToBytes(signatureHex)
    if (pubBytes.length !== 32 || sigBytes.length !== 64) {
      return false
    }
    const key = await globalThis.crypto.subtle.importKey(
      'raw',
      toArrayBuffer(pubBytes),
      { name: 'Ed25519' },
      false,
      ['verify'],
    )
    const msg = new TextEncoder().encode(canonicalizeJson(payload))
    return await globalThis.crypto.subtle.verify(
      { name: 'Ed25519' },
      key,
      toArrayBuffer(sigBytes),
      toArrayBuffer(msg),
    )
  } catch {
    return false
  }
}
