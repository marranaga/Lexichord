import { strokeFromKeys, type Stroke, type StenoKey } from './keys'

const PACKET_LENGTH = 6
const START_FLAG = 0x80

/**
 * Key for each of bits 6..0 of each packet byte (index 0 is bit 6).
 * null marks bits we ignore: Fn, power, and the reserved bits.
 * Layout: QMK "Stenography" docs, GeminiPR section.
 */
const BIT_KEYS: readonly (readonly (StenoKey | null)[])[] = [
  [null, '#', '#', '#', '#', '#', '#'],
  ['S-', 'S-', 'T-', 'K-', 'P-', 'W-', 'H-'],
  ['R-', 'A-', 'O-', '*', '*', null, null],
  [null, '*', '*', '-E', '-U', '-F', '-R'],
  ['-P', '-B', '-L', '-G', '-T', '-S', '-D'],
  ['#', '#', '#', '#', '#', '#', '-Z']
]

function decode(packet: readonly number[]): Stroke | null {
  const pressed = new Set<StenoKey>()
  packet.forEach((byte, row) => {
    BIT_KEYS[row].forEach((key, i) => {
      if (key !== null && byte & (1 << (6 - i))) pressed.add(key)
    })
  })
  return pressed.size === 0 ? null : strokeFromKeys([...pressed])
}

/** Stateful decoder for the 6-byte Gemini PR serial protocol. */
export class GeminiPrParser {
  private packet: number[] = []

  push(chunk: Uint8Array): Stroke[] {
    const strokes: Stroke[] = []
    for (const byte of chunk) {
      if (byte & START_FLAG) this.packet = [byte]
      else if (this.packet.length > 0) this.packet.push(byte)
      // A continuation byte with no packet in progress is line noise.
      if (this.packet.length === PACKET_LENGTH) {
        const stroke = decode(this.packet)
        if (stroke !== null) strokes.push(stroke)
        this.packet = []
      }
    }
    return strokes
  }

  reset(): void {
    this.packet = []
  }
}
