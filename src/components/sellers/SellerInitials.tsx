/** "Lena Hoffmann" → "LH": tells the rows apart better than one icon for everybody */
export function SellerInitials({ name }: { name?: string }) {
  const letters = (name ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part[0])
    .filter((letter) => /\p{L}/u.test(letter));
  const text = (letters.length > 1 ? letters[0] + letters[letters.length - 1] : letters[0]) ?? '?';
  return (
    <span aria-hidden="true" className="font-display text-sm font-bold">
      {text.toUpperCase()}
    </span>
  );
}
