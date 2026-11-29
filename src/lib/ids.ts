/**
 * Generování Item ID podle README hubu: `<klíč-projektu>-<5 znaků>`.
 * Abeceda vynechává znaky, které se pletou (0/o, 1/l/i).
 */

export const ID_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'
export const ID_LENGTH = 5

type RandomFill = (bytes: Uint8Array) => Uint8Array

const defaultRandom: RandomFill = (bytes) => crypto.getRandomValues(bytes)

/** Náhodný suffix ID. Bajty nad násobkem délky abecedy se zahodí, ať jsou znaky rovnoměrné. */
export function randomSuffix(random: RandomFill = defaultRandom): string {
  const limit = 256 - (256 % ID_ALPHABET.length)
  let suffix = ''
  while (suffix.length < ID_LENGTH) {
    for (const byte of random(new Uint8Array(ID_LENGTH * 2))) {
      if (byte >= limit) continue
      suffix += ID_ALPHABET[byte % ID_ALPHABET.length]
      if (suffix.length === ID_LENGTH) break
    }
  }
  return suffix
}

/** Je `id` platné Item ID projektu s klíčem `key`? */
export function isItemId(id: string, key: string): boolean {
  const prefix = `${key}-`
  if (!key || !id.startsWith(prefix)) return false
  const suffix = id.slice(prefix.length)
  return suffix.length === ID_LENGTH && [...suffix].every((c) => ID_ALPHABET.includes(c))
}

/**
 * Nové ID, které v projektu ještě není (`taken`). Po 1000 kolizích to vzdá,
 * což při 31^5 možnostech znamená chybu v `random`, ne plný projekt.
 */
export function newItemId(
  key: string,
  taken: ReadonlySet<string>,
  random: RandomFill = defaultRandom,
): string {
  if (!key) throw new Error('Projekt nemá v PROJECT.md vyplněný key, ID nejde vytvořit.')
  for (let attempt = 0; attempt < 1000; attempt++) {
    const id = `${key}-${randomSuffix(random)}`
    if (!taken.has(id)) return id
  }
  throw new Error('Nepodařilo se vygenerovat volné ID.')
}
