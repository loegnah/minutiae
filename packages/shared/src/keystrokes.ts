const INITIALS = [..."ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ"];
const VOWELS = "ㅏ ㅐ ㅑ ㅒ ㅓ ㅔ ㅕ ㅖ ㅗ ㅗㅏ ㅗㅐ ㅗㅣ ㅛ ㅜ ㅜㅓ ㅜㅔ ㅜㅣ ㅠ ㅡ ㅡㅣ ㅣ".split(
  " ",
);
const FINALS =
  " ㄱ ㄲ ㄱㅅ ㄴ ㄴㅈ ㄴㅎ ㄷ ㄹ ㄹㄱ ㄹㅁ ㄹㅂ ㄹㅅ ㄹㅌ ㄹㅍ ㄹㅎ ㅁ ㅂ ㅂㅅ ㅅ ㅆ ㅇ ㅈ ㅊ ㅋ ㅌ ㅍ ㅎ".split(
    " ",
  );
const FIRST_SYLLABLE = 0xac00;
const LAST_SYLLABLE = 0xd7a3;

function keysOfChar(char: string): string {
  const code = char.charCodeAt(0);
  if (code < FIRST_SYLLABLE || code > LAST_SYLLABLE) return char;
  const index = code - FIRST_SYLLABLE;
  return (
    INITIALS[Math.floor(index / (VOWELS.length * FINALS.length))] +
    VOWELS[Math.floor(index / FINALS.length) % VOWELS.length] +
    FINALS[index % FINALS.length]
  );
}

/** NFC, because macOS can hand over file names with split Hangul. */
export function foldText(text: string): string {
  return text.normalize("NFC").toLowerCase();
}

/**
 * Hangul as the keys that type it. While "프록시" is typed the input shows "플" before "프로",
 * which is no prefix of the word; as keys every step is one.
 */
export function toKeystrokes(folded: string): string {
  let keys = "";
  for (let i = 0; i < folded.length; i += 1) keys += keysOfChar(folded[i]);
  return keys;
}

/** For each keystroke, the index of the character it belongs to. */
export function keystrokeOwners(folded: string): number[] {
  const owners: number[] = [];
  for (let i = 0; i < folded.length; i += 1) {
    for (let k = keysOfChar(folded[i]).length; k > 0; k -= 1) owners.push(i);
  }
  return owners;
}
