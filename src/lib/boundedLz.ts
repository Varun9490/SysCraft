/**
 * Bounded LZ-string /EncodedURIComponent decoder.
 *
 * `lz-string`'s `decompressFromEncodedURIComponent` materialises the whole
 * output before a caller can inspect its length. A 30 KB fragment can expand
 * to several megabytes of repeated text (a zip bomb), so a size cap checked
 * *after* decryption still pays the full allocation cost. This decoder is the
 * same LZW algorithm as lz-string's URI-safe variant with one extra guard:
 * output is counted as it is emitted and decoding aborts the moment the cap
 * would be exceeded. Nothing here touches a browser API, so it is safe in
 * Vitest, SSR, and Workers.
 *
 * The URI alphabet and bit layout mirror lz-string 1.5.x exactly:
 * 6-bit characters, reset value 32, and the `+`/`-`/`$` tail. Space is
 * normalised to `+` just like the upstream decoder.
 */

const URI_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+-$";
const URI_VALUES = new Map<string, number>([...URI_ALPHABET].map((char, index) => [char, index]));
const RESET_VALUE = 32;

export interface BoundedDecompressResult {
  ok: boolean;
  text?: string;
  /** Set when the output cap was hit; the caller can give an honest reason. */
  reason?: "too-large" | "invalid" | "empty";
}

/**
 * Decode an lz-string URI-safe fragment, never emitting more than
 * `maxOutputChars` characters. Returns `{ ok: false, reason: "too-large" }`
 * instead of a partial string, so callers never render truncated scenes.
 */
export function boundedDecompressFromEncodedURIComponent(
  input: string,
  maxOutputChars: number,
): BoundedDecompressResult {
  if (typeof input !== "string" || input.length === 0) return { ok: false, reason: "empty" };
  const cap = Number.isFinite(maxOutputChars) ? Math.max(0, Math.floor(maxOutputChars)) : 0;
  const source = input.replace(/ /g, "+");
  const nextValue = (index: number): number => URI_VALUES.get(source.charAt(index)) ?? 0;

  let value = nextValue(0);
  let position = RESET_VALUE;
  let index = 1;
  const readBits = (count: number): number => {
    let bits = 0;
    let power = 1;
    for (let i = 0; i < count; i += 1) {
      if (position === 0) {
        position = RESET_VALUE;
        value = nextValue(index++);
      }
      if ((value & position) > 0) bits |= power;
      power <<= 1;
      position >>= 1;
    }
    return bits;
  };

  try {
    const first = readBits(2);
    if (first === 2) return { ok: true, text: "" };
    let character = String.fromCharCode(first === 0 ? readBits(8) : readBits(16));

    const dictionary: string[] = [];
    const result: string[] = [];
    let emitted = 0;
    if (character.length > cap) return { ok: false, reason: "too-large" };
    dictionary[3] = character;
    result.push(character);
    emitted += character.length;
    let word = character;
    let enlargeIn = 4;
    let dictSize = 4;
    let numBits = 3;

    for (;;) {
      if (index > source.length) return { ok: false, reason: "invalid" };
      const code = readBits(numBits);
      if (code === 2) return { ok: true, text: result.join("") };
      if (code === 0 || code === 1) {
        const raw = code === 0 ? readBits(8) : readBits(16);
        dictionary[dictSize++] = String.fromCharCode(raw);
        character = dictionary[dictSize - 1]!;
        enlargeIn -= 1;
      } else {
        character = dictionary[code] ?? (code === dictSize ? word + word.charAt(0) : "");
        if (character.length === 0) return { ok: false, reason: "invalid" };
      }

      if (enlargeIn === 0) {
        enlargeIn = 2 ** numBits;
        numBits += 1;
      }
      if (emitted + character.length > cap) return { ok: false, reason: "too-large" };
      result.push(character);
      emitted += character.length;
      dictionary[dictSize++] = word + character.charAt(0);
      enlargeIn -= 1;
      word = character;
      if (enlargeIn === 0) {
        enlargeIn = 2 ** numBits;
        numBits += 1;
      }
    }
  } catch {
    return { ok: false, reason: "invalid" };
  }
}
