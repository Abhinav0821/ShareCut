import type { Kind } from '../../shared/types.ts'
import type { Box, Word } from './model.ts'

const LETTER = /\p{Script=Devanagari}/gu
/** Words in the Devanagari script, with their own digits or with ordinary ones. */
export const isHindi = (s: string) => { const n = s.match(LETTER)?.length ?? 0; return n > 0 && n >= s.replace(/[^\p{L}\p{M}\p{N}]/gu, '').length * 0.6 }
/** ₹१८,५०० and ₹18,500 are the same amount, and every rule after this one knows only the second. */
export const plainDigits = (s: string) => s.replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x966))

interface Pixels { width: number; height: number; data: Uint8ClampedArray }

/**
 * The letters of a Hindi word hang from one line drawn across the whole word. The English reader makes nonsense of
 * them, so among the words it is unsure of, that line tells whether reading again in Hindi is worth the time.
 */
export function looksHindi({ width, height, data }: Pixels, words: readonly Word[]): boolean {
  const light = (x: number, y: number) => { const i = (y * width + x) * 4; return data[i]! * 0.3 + data[i + 1]! * 0.6 + data[i + 2]! * 0.1 }
  return words.some(({ box, conf }) => {
    const x0 = Math.max(0, Math.round(box.x)), x1 = Math.min(width, Math.round(box.x + box.w)), y0 = Math.max(0, Math.round(box.y)), y1 = Math.min(height, Math.round(box.y + box.h))
    const w = x1 - x0, h = y1 - y0
    if (conf > 80 || h < 14 || w < h * 0.9) return false
    let low = 255, high = 0, sum = 0
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x += 2) { const v = light(x, y); low = Math.min(low, v); high = Math.max(high, v); sum += v }
    if (high - low < 60) return false
    // Text takes up less room than what is behind it, so the average is close to the background.
    const middle = (low + high) / 2, onLight = sum / (h * Math.ceil(w / 2)) > middle
    const ink = (x: number, y: number) => (light(x, y) < middle) === onLight
    let line = -1
    // Vowel signs stand above the line. The border of a table or a picture is at the very edge.
    for (let y = Math.round(y0 + h * 0.18); y < y0 + h * 0.45 && line < 0; y++) {
      let run = 0
      for (let x = x0; x < x1; x++) { run = ink(x, y) ? run + 1 : 0; if (run > w * 0.85) { line = y; break } }
    }
    if (line < 0) return false
    // Letters hang below it. A drawn line has nothing there, and a filled shape has everything.
    let below = 0, all = 0
    for (let y = Math.round(line + h * 0.2); y < y1; y++) for (let x = x0; x < x1; x++) { all++; if (ink(x, y)) below++ }
    return all > 0 && below / all > 0.08 && below / all < 0.6
  })
}

const share = (a: Box, b: Box) => {
  const both = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y))
  return both / Math.max(1, Math.min(a.w * a.h, b.w * b.h))
}

/** Puts the Hindi words in the place of the nonsense that was read there. Clear English stays. */
export function mergeHindi(english: readonly Word[], hindi: readonly Word[]): Word[] {
  let words = [...english]
  // The Hindi reader knows the rupee sign better. The English one takes it for a digit and makes the amount bigger.
  const rupees = hindi.filter((w) => /^₹/.test(w.text))
  words = words.map((e) => {
    const twin = /^\d[\d,]*(?:\.\d{2})?$/.test(e.text) && rupees.find((r) => share(r.box, e.box) > 0.6)
    return twin ? { ...e, rupee: e.box.x - twin.box.x < e.box.h * 0.3 ? 'inside' as const : 'before' as const } : e
  })
  for (const w of hindi) {
    if (!isHindi(w.text) || w.conf < 20) continue
    const there = words.filter((e) => !isHindi(e.text) && share(e.box, w.box) > 0.4)
    const rival = Math.max(0, ...there.filter((e) => /[\p{L}\p{N}]/u.test(e.text)).map((e) => e.conf))
    if (w.conf >= 50 ? w.conf < rival - 5 : rival > 50) continue
    // A Hindi word can run into an English one, as in "जन्म तिथि/DOB". What was read clearly stays beside it.
    words = [...words.filter((e) => !there.includes(e) || (e.conf > 85 && /[A-Za-z]{2}|\d{3}/.test(e.text))), { ...w, text: plainDigits(w.text) }]
  }
  return words
}

const LABELS: [Kind, RegExp][] = [
  ['name', /^(?:(?:पूरा|पिता का|माता का|पति का|पत्नी का|ग्राहक का|किरायेदार का|मालिक का|मरीज का|खाताधारक का)\s+)?नाम$|^(?:ग्राहक|खाताधारक|यात्री|मरीज|किरायेदार|मकान मालिक|प्राप्तकर्ता)$/],
  ['address', /^(?:(?:स्थायी|वर्तमान|घर का|डिलीवरी)\s+)?पता$/],
  ['phone', /^(?:मोबाइल|फ़ोन|फोन|संपर्क|दूरभाष)(?:\s+(?:नंबर|नं\.?|संख्या))?$/],
  ['account', /^(?:खाता|उपभोक्ता|बैंक खाता)\s*(?:संख्या|नंबर|नं\.?|क्रमांक)?$/],
  ['order', /^(?:ऑर्डर|रसीद|बिल|बुकिंग)\s*(?:संख्या|नंबर|नं\.?|क्रमांक|आईडी)$/],
  ['balance', /^(?:शेष|उपलब्ध|बैलेंस)(?:\s+(?:राशि|शेष|बैलेंस))?$/],
]
/** What a Hindi label promises. It has to be the whole label, because पता also means "known". */
export const hindiLabel = (text: string): Kind | undefined => {
  const t = text.split(':')[0]!.split(' / ').map((s) => s.trim()).find(isHindi)
  return t && (text.includes(':') || t.length <= 24) ? LABELS.find(([, re]) => re.test(t.normalize('NFC')))?.[0] : undefined
}

const NAMES = new Set(`अनन्या राहुल रोहित सुनीता अमित अनिल सुनील संजय विजय अजय राजेश मुकेश सुरेश रमेश महेश दिनेश राकेश मनोज विनोद प्रमोद अशोक आनंद अर्जुन करण कुणाल विकास विशाल विवेक
नेहा पूजा प्रिया प्रियंका अंजलि आरती रीना मीना सीमा रेखा गीता सीता राधा लक्ष्मी सरस्वती कविता सविता ममता संगीता अनीता सुषमा ज्योति निशा श्रेया साक्षी दिव्या काव्या मीरा नंदिनी शालिनी मोहित निखिल नितिन
गौरव सौरभ अभिषेक आदित्य आकाश आर्यन ईशान हर्ष यश वरुण तरुण अरुण कार्तिक मोहन सोहन गोपाल कृष्णा रवि मनीष आशीष सतीश नरेश योगेश जितेंद्र धर्मेंद्र राजेंद्र सुरेंद्र नरेंद्र देवेंद्र इमरान सलमान आयशा फातिमा फरहान`.split(/\s+/))
const SURNAMES = new Set(`शर्मा वर्मा गुप्ता सिंह कुमार कुमारी यादव मिश्रा मिश्र तिवारी पांडे पाण्डेय दुबे चौहान राजपूत ठाकुर पटेल शाह मेहता जोशी अग्रवाल बंसल गोयल जैन खन्ना कपूर मल्होत्रा चोपड़ा अरोड़ा भाटिया सक्सेना श्रीवास्तव त्रिपाठी
शुक्ला द्विवेदी चतुर्वेदी देवी नायर मेनन राव रेड्डी खान अंसारी कुरैशी शेख चौधरी सैनी राठौर सोलंकी परमार बिष्ट रावत नेगी दास बनर्जी मुखर्जी घोष`.split(/\s+/))
const TITLE = /^(?:श्री|श्रीमती|सुश्री|कुमारी|डॉ|डॉ\.)$/
const PLACE = /^(?:नगर|मार्ग|गली|कॉलोनी|कालोनी|सेक्टर|मोहल्ला|विहार|मकान|फ्लैट|फ़्लैट|प्लॉट|रोड|चौक|वार्ड|ब्लॉक|अपार्टमेंट|पिन)$/

/** Names and addresses in Hindi text, as word positions. Hindi has no capitals, so names come from a list, a surname or a title. */
export function hindiSpans(words: readonly Word[]): { kind: Kind; from: number; to: number }[] {
  const bare = words.map((w) => w.text.normalize('NFC').replace(/[^\p{Script=Devanagari}\p{N}.]/gu, '').replace(/।$/, ''))
  const out: { kind: Kind; from: number; to: number }[] = []
  const places = bare.flatMap((w, i) => (PLACE.test(w) ? [i] : []))
  if (places.length && words.some((w) => /\d/.test(plainDigits(w.text))) && (places.length > 1 || words.some((w) => /,$/.test(w.text)))) {
    const number = bare.findIndex((w) => /^\d+/.test(plainDigits(w)))
    let to = words.length
    while (to > 0 && /^(?:\d{1,2}[:.]\d{2}|[AP]M)$/i.test(words[to - 1]!.text)) to--
    out.push({ kind: 'address', from: Math.min(places[0]!, number), to })
  }
  bare.forEach((w, i) => {
    if (out.some((s) => i >= s.from && i < s.to)) return
    if (TITLE.test(w) && bare[i + 1] && isHindi(bare[i + 1]!)) out.push({ kind: 'name', from: i + 1, to: Math.min(words.length, i + 2 + (SURNAMES.has(bare[i + 2] ?? '') ? 1 : 0)) })
    else if (NAMES.has(w)) out.push({ kind: 'name', from: i, to: i + 1 + (SURNAMES.has(bare[i + 1] ?? '') ? 1 : 0) })
    // A surname alone is a name too, and so is the word before it.
    else if (SURNAMES.has(w) && !/^(?:कुमारी|देवी|दास)$/.test(w)) out.push({ kind: 'name', from: i && isHindi(bare[i - 1]!) && bare[i - 1]!.length > 2 && !/[,।:]$/.test(words[i - 1]!.text) ? i - 1 : i, to: i + 1 })
  })
  return out
}
