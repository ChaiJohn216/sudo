import type { GenesisBlock, LedgerEvent, LedgerEventType, EventPayloadMap, ActorSnapshot } from './types.js'

function sortDeep(value: unknown): unknown {
  if (value === null || typeof value !== 'object') {
    return value
  }
  if (Array.isArray(value)) {
    return value.map(sortDeep)
  }
  const sorted: Record<string, unknown> = {}
  const keys = Object.keys(value as Record<string, unknown>).sort()
  for (const key of keys) {
    const v = (value as Record<string, unknown>)[key]
    if (v !== undefined) {
      sorted[key] = sortDeep(v)
    }
  }
  return sorted
}

export function canonicalizeJson(value: unknown): string {
  return JSON.stringify(sortDeep(value))
}

export function bytesToHex(bytes: Uint8Array): string {
  let out = ''
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0')
  }
  return out
}

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim().toLowerCase()
  if (clean.length % 2 !== 0 || !/^[0-9a-f]*$/.test(clean)) {
    throw new Error('Invalid hex string')
  }
  const out = new Uint8Array(clean.length / 2)
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16)
  }
  return out
}

export async function sha256Hex(input: string | Uint8Array): Promise<string> {
  const data = typeof input === 'string' ? new TextEncoder().encode(input) : input
  const copy = new Uint8Array(data.byteLength)
  copy.set(data)
  const digest = await globalThis.crypto.subtle.digest('SHA-256', copy)
  return bytesToHex(new Uint8Array(digest))
}

export async function computeGenesisHash(genesis: GenesisBlock): Promise<string> {
  return sha256Hex(canonicalizeJson(genesis))
}

export async function computeEventHash(
  envelopeWithoutHash: Omit<LedgerEvent, 'event_hash'>,
): Promise<string> {
  return sha256Hex(canonicalizeJson(envelopeWithoutHash))
}

export async function computeRollingRoot(prevRoot: string, eventHash: string): Promise<string> {
  return sha256Hex(`${prevRoot}:${eventHash}`)
}

export async function createEventEnvelope<T extends LedgerEventType>(params: {
  seq: number
  prev_hash: string
  timestamp: string
  type: T
  actor: ActorSnapshot
  payload: EventPayloadMap[T]
}): Promise<LedgerEvent> {
  const body = {
    v: 1 as const,
    seq: params.seq,
    prev_hash: params.prev_hash,
    timestamp: params.timestamp,
    type: params.type,
    actor: params.actor,
    payload: params.payload,
  }
  const event_hash = await computeEventHash(body as Omit<LedgerEvent, 'event_hash'>)
  return {
    ...body,
    event_hash,
  } as LedgerEvent
}
