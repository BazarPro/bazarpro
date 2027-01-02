/** Letters that are no Western European one with a sign on top */
const PLAIN: Record<string, string> = { ł: 'l', Ł: 'L', đ: 'd', Đ: 'D', ı: 'i' };

/** What the fonts built into every PDF reader have (WinAnsi) */
const KNOWN = /[\x20-\x7e\xa0-\xff€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ\n\t]/;

/** The font of a PDF knows Western European letters only: "Łukasz" is "Lukasz". */
export function printable(line: string): string {
  return [...line.normalize('NFC').replace(/\p{Extended_Pictographic}|‍|️/gu, keepKnown)]
    .map((char) => {
      if (KNOWN.test(char)) return char;
      if (PLAIN[char]) return PLAIN[char];
      const plain = char.normalize('NFD').replace(/\p{M}/gu, '');
      return /^[\x20-\x7e]+$/.test(plain) ? plain : '?';
    })
    .join('');
}

/** © and ™ count as pictures too, but the font has them */
const keepKnown = (char: string) => (KNOWN.test(char) ? char : '');
