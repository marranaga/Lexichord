const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Whether `word` matches a library search. Without a `*` the query matches anywhere in the word; with
 * one, `*` stands for any run of characters and the pattern must match the whole word (`ca*` is words
 * starting with "ca", `*ing` is words ending in "ing"). Case is ignored; a blank query matches all.
 */
export function matchesQuery(word: string, query: string): boolean {
  const needle = query.trim().toLowerCase()
  if (needle === '') return true
  const haystack = word.toLowerCase()
  if (!needle.includes('*')) return haystack.includes(needle)
  const pattern = needle.split('*').map(escapeRegExp).join('.*')
  return new RegExp(`^${pattern}$`, 's').test(haystack)
}
