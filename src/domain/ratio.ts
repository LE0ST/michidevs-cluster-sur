/** Redondea una fracción exacta al binary64 más cercano (empates al par). */
export function bigintRatioToFloat64(num: bigint, den: bigint): number {
  if (den <= 0n) throw new RangeError("El denominador debe ser positivo");
  if (num === 0n) return 0;
  const magnitude = num < 0n ? -num : num;
  let exponent = magnitude.toString(2).length - den.toString(2).length;
  const belowPower = exponent >= 0
    ? magnitude < (den << BigInt(exponent))
    : (magnitude << BigInt(-exponent)) < den;
  if (belowPower) exponent--;

  // En la zona subnormal la separación entre valores queda fija en 2^-1074.
  const spacing = Math.max(exponent - 52, -1074);
  if (exponent > 1023) return num < 0n ? -Infinity : Infinity;
  const dividend = spacing < 0 ? magnitude << BigInt(-spacing) : magnitude;
  const divisor = spacing > 0 ? den << BigInt(spacing) : den;
  let significand = dividend / divisor;
  const twiceRemainder = 2n * (dividend % divisor);
  if (twiceRemainder > divisor || (twiceRemainder === divisor && significand % 2n === 1n)) {
    significand++;
  }
  // El cociente redondeado cabe exactamente en binary64, incluido el acarreo 2^53.
  const absolute = Number(significand) * 2 ** spacing;
  return num < 0n ? -absolute : absolute;
}
