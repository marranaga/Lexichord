/** A stroke in canonical Plover notation, e.g. "KAT", "*EUPB", "-T", "1-9". */
export type Stroke = string
export type Outline = Stroke[]

/** Steno keys in steno order; right-side keys carry a leading hyphen. */
export const STENO_KEYS = [
  '#',
  'S-',
  'T-',
  'K-',
  'P-',
  'W-',
  'H-',
  'R-',
  'A-',
  'O-',
  '*',
  '-E',
  '-U',
  '-F',
  '-R',
  '-P',
  '-B',
  '-L',
  '-G',
  '-T',
  '-S',
  '-D',
  '-Z'
] as const
export type StenoKey = (typeof STENO_KEYS)[number]

const LETTER = STENO_KEYS.map((k) => k.replace('-', ''))
/** Index of the first key that may follow an explicit hyphen (-E). */
const FIRST_AFTER_HYPHEN = 11
const FIRST_RIGHT = 13
/** Key index -> digit shown when the number bar is held. */
const DIGIT_OF_KEY = new Map<number, string>([
  [1, '1'],
  [2, '2'],
  [4, '3'],
  [6, '4'],
  [8, '5'],
  [9, '0'],
  [13, '6'],
  [15, '7'],
  [17, '8'],
  [19, '9']
])
const KEY_OF_DIGIT = new Map([...DIGIT_OF_KEY].map(([key, digit]) => [digit, key]))

// A stroke is held as a bitmask with bit i set when key i (STENO_KEYS order) is down, so parsing a
// large dictionary does not allocate a collection per stroke.
const bit = (i: number): number => 1 << i
const maskOf = (indexes: Iterable<number>): number => [...indexes].reduce((m, i) => m | bit(i), 0)
/** Keys whose presence makes a hyphen unnecessary: A O * E U. */
const IMPLICIT_HYPHEN_MASK = maskOf([8, 9, 10, 11, 12])
const DIGIT_KEYS_MASK = maskOf(DIGIT_OF_KEY.keys())
const RIGHT_SIDE_MASK = maskOf(LETTER.keys()) & ~(bit(FIRST_RIGHT) - 1)

function format(pressed: number): Stroke {
  const useDigits = (pressed & bit(0)) !== 0 && (pressed & DIGIT_KEYS_MASK) !== 0
  let hyphenPending = (pressed & IMPLICIT_HYPHEN_MASK) === 0 && (pressed & RIGHT_SIDE_MASK) !== 0
  let out = ''
  for (let i = 0; i < LETTER.length; i++) {
    if ((pressed & bit(i)) === 0 || (i === 0 && useDigits)) continue
    if (hyphenPending && i >= FIRST_RIGHT) {
      out += '-'
      hyphenPending = false
    }
    out += useDigits ? (DIGIT_OF_KEY.get(i) ?? LETTER[i]) : LETTER[i]
  }
  return out
}

export function parseStroke(text: string): Stroke | null {
  let pressed = 0
  let next = 0
  let hyphenSeen = false
  for (let at = 0; at < text.length; at++) {
    const c = text[at]
    if (c === '-') {
      if (hyphenSeen) return null
      hyphenSeen = true
      next = Math.max(next, FIRST_AFTER_HYPHEN)
      continue
    }
    let index = KEY_OF_DIGIT.get(c) ?? -1
    if (index !== -1) {
      if (index < next) return null
      pressed |= bit(0)
    } else {
      for (let i = next; i < LETTER.length; i++) {
        if (LETTER[i] === c) {
          index = i
          break
        }
      }
      if (index === -1) return null
    }
    pressed |= bit(index)
    next = index + 1
  }
  return pressed === 0 ? null : format(pressed)
}

export function strokeFromKeys(keys: readonly StenoKey[]): Stroke {
  if (keys.length === 0) throw new Error('A stroke needs at least one key')
  return format(maskOf(keys.map((k) => STENO_KEYS.indexOf(k))))
}

export function parseOutline(text: string): Outline | null {
  const strokes: Outline = []
  for (const part of text.split('/')) {
    const stroke = parseStroke(part)
    if (stroke === null) return null
    strokes.push(stroke)
  }
  return strokes
}

export function formatOutline(outline: Outline): string {
  return outline.join('/')
}
