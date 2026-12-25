/** Patterns used on the device to detect, and on the server to refuse, raw identifiers. */
export const EMAIL = /[\w.+-]+\s?@\s?[\w-]+(?:\.[\w-]+)+/
export const UPI = /(?<![\w@])[\w.+-]{2,}@[a-z][a-z0-9-]{1,30}(?![\w-]|\.[a-z])/i
export const SECRET =
  /\b(?:sk|pk|rk)[-_](?:live|test|ant|proj)?[-_]?[A-Za-z0-9_-]{12,}|\bgh[pousr]_[A-Za-z0-9]{16,}|\bAKIA[0-9A-Z]{12,}|\beyJ[\w-]{10,}\.[\w-]{6,}(?:\.[\w-]+)?/
const CARD_RUN = /\b\d(?:[ -]?\d){12,18}\b/g

export function luhn(digits: string): boolean {
  let sum = 0
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i])
    if (i % 2 === 1) { d *= 2; if (d > 9) d -= 9 }
    sum += d
  }
  return sum % 10 === 0
}

export const hasFullCard = (s: string) =>
  [...s.matchAll(CARD_RUN)].some((m) => luhn(m[0].replace(/\D/g, '')))

export const hasRawIdentifier = (s: string) => EMAIL.test(s) || UPI.test(s) || SECRET.test(s) || hasFullCard(s)

/** Blanks raw identifiers that the user chose to leave readable, so that the text can still be checked. */
export function withholdRaw(s: string): string {
  const all = (re: RegExp) => new RegExp(re.source, 'g' + re.flags)
  return s.replace(all(EMAIL), '(email visible)').replace(all(UPI), '(payment address visible)').replace(all(SECRET), '(key visible)')
    .replace(CARD_RUN, (run) => (luhn(run.replace(/\D/g, '')) ? '(card visible)' : run))
}
