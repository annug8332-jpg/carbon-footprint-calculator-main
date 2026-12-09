'use strict';

/**
 * Exact decimal arithmetic for emissions.
 *
 * JavaScript floats cannot represent 0.1 exactly, so 3 * 0.1 gives
 * 0.30000000000000004. To make "10 km x 0.1 kg/km = exactly 1 kg" always true
 * we do all maths on BigInt integers scaled by 10^6 (six decimal places) and
 * only convert back to a normal number for the JSON response.
 */

const DIGITS = 6;
const ONE = 10n ** BigInt(DIGITS);
const HALF = ONE / 2n;
const MAX_ABS = 1e15; // keeps Number.toFixed() out of exponent notation

/** Convert a number or numeric string into a scaled BigInt (6 decimal places). */
function toScaled(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || Math.abs(n) >= MAX_ABS) {
    throw new RangeError('Value is not a usable finite number');
  }
  const [whole, frac] = Math.abs(n).toFixed(DIGITS).split('.');
  const scaled = BigInt(whole + frac);
  return n < 0 ? -scaled : scaled;
}

/** Multiply two non-negative scaled values, rounding half up to 6 decimals. */
function mul(a, b) {
  return (a * b + HALF) / ONE;
}

/** Scaled BigInt -> decimal string with no trailing zeros ("1", "0.3", "12.75"). */
function format(scaled) {
  const negative = scaled < 0n;
  const abs = negative ? -scaled : scaled;
  const whole = (abs / ONE).toString();
  const frac = (abs % ONE).toString().padStart(DIGITS, '0').replace(/0+$/, '');
  return (negative ? '-' : '') + whole + (frac ? '.' + frac : '');
}

/** Scaled BigInt -> JS number (safe, because it goes through the exact string). */
function toNumber(scaled) {
  return Number(format(scaled));
}

module.exports = { toScaled, mul, format, toNumber, ONE };
