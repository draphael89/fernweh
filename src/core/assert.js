// @ts-check
// Exhaustiveness guard for discriminated unions (verified statically by tsc and enforced at runtime).

/**
 * Asserts a code path is unreachable after exhausting every variant of a union.
 * @param {never} value
 * @param {string} [label]
 * @returns {never}
 */
export function assertNever(value, label = 'Unexpected discriminant') {
  throw new Error(`${label}: ${JSON.stringify(value)}`);
}
