// Digits sit on a wheel that keeps turning past 9, so 9 to 10 rolls forward
// one step instead of spinning back through every number.
const mod10 = (n: number) => ((n % 10) + 10) % 10;

/** The wheel position that shows `digit`, reached by turning the way the number moved. */
export function turnTo(position: number, digit: number, up: boolean) {
  return up ? position + mod10(digit - position) : position - mod10(position - digit);
}

/** Digits with their place counted from the ones, so a new tens digit leaves the ones alone. */
export function placedDigits(value: number) {
  const digits = String(Math.max(0, Math.trunc(value))).split("");
  return digits.map((digit, index) => ({ place: digits.length - 1 - index, digit: Number(digit) }));
}
