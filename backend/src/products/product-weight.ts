// Only use a single, whole-gram package mass. Leave ranges and pack counts for review.
export function packageGrams(name: string): number | undefined {
  const matches = [...name.matchAll(/(?<![\p{L}\d.,])([0-9]+(?:[.,][0-9]+)?)\s*(kg|кг|g|гр?)(?![\p{L}\d])/giu)];
  if (matches.length !== 1) return;
  const [match] = matches;
  if (/\d\s*[-–—хx×*/+]\s*$/iu.test(name.slice(0, match.index)) ||
      /^\s*[хx×*/+]\s*\d/iu.test(name.slice(match.index! + match[0].length))) return;
  const [whole, fraction = ''] = match[1].split(/[.,]/);
  const digits = /^[kк]/iu.test(match[2]) ? 3 : 0;
  if (/[1-9]/.test(fraction.slice(digits))) return;
  const grams = Number(whole + fraction.slice(0, digits).padEnd(digits, '0'));
  return grams > 0 && grams <= 2147483647 ? grams : undefined;
}
