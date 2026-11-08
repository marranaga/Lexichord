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
/** Keys whose presence makes a hyphen unnecessary: A O * E U. */
const IMPLICIT_HYPHEN = new Set([8, 9, 10, 11, 12])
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

function format(pressed: ReadonlySet<number>): Stroke {
  const useDigits = pressed.has(0) && [...pressed].some((i) => DIGIT_OF_KEY.has(i))
  const ordered = [...pressed].sort((a, b) => a - b)
  const needsHyphen =
    !ordered.some((i) => IMPLICIT_HYPHEN.has(i)) && ordered.some((i) => i >= FIRST_RIGHT)
  let out = ''
  let hyphenDone = !needsHyphen
  for (const i of ordered) {
    if (i === 0 && useDigits) continue
    if (!hyphenDone && i >= FIRST_RIGHT) {
      out += '-'
      hyphenDone = true
    }
    out += useDigits ? (DIGIT_OF_KEY.get(i) ?? LETTER[i]) : LETTER[i]
  }
  return out
}

export function parseStroke(text: string): Stroke | null {
  if (text.length === 0) return null
  const pressed = new Set<number>()
  let next = 0
  let hyphenSeen = false
  for (const c of text) {
    if (c === '-') {
      if (hyphenSeen) return null
      hyphenSeen = true
      next = Math.max(next, FIRST_AFTER_HYPHEN)
      continue
    }
    let index: number
    if (KEY_OF_DIGIT.has(c)) {
      index = KEY_OF_DIGIT.get(c)!
      if (index < next) return null
      pressed.add(0)
    } else {
      index = LETTER.findIndex((letter, i) => i >= next && letter === c)
      if (index === -1) return null
    }
    pressed.add(index)
    next = index + 1
  }
  if (pressed.size === 0) return null
  return format(pressed)
}

export function strokeFromKeys(keys: readonly StenoKey[]): Stroke {
  if (keys.length === 0) throw new Error('A stroke needs at least one key')
  return format(new Set(keys.map((k) => STENO_KEYS.indexOf(k))))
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
