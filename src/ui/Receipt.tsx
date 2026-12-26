/** The landing page's demonstration: one bill, cut a few times, then left on the finished copy. Private lines get tape, proof gets marker. */
const LINES: [text: string, amount: string, role: 'plain' | 'private' | 'proof', big?: boolean][] = [
  ['Harbour Noodle Co.', '', 'plain', true],
  ['Maya Fernandes', '', 'private'],
  ['14 Juniper Lane, Flat 3', '', 'private'],
  ['Card charged', '$24.90', 'proof'],
  ['Card charged', '$24.90', 'proof'],
  ['Visa ending 4417', '', 'private'],
]

const Copy = ({ cut }: { cut?: boolean }) => (
  <span className={cut ? 'copy cut' : 'copy'}>
    {LINES.map(([text, amount, role, big], i) => (
      <span key={i} className={`line ${role} ${big ? 'big' : ''}`}><span>{text}</span>{amount && <span>{amount}</span>}</span>
    ))}
  </span>
)

export function Receipt({ onTry }: { onTry: () => void }) {
  return (
    <button className="receipt" onClick={onTry} aria-label="Try the example: a bill charged twice. Both charges stay visible while the name, address and card are covered.">
      <span className="paper" aria-hidden="true"><Copy /><Copy cut /><i className="blade" /></span>
      <b className="tag kept" aria-hidden="true">Proof stays</b>
      <b className="tag gone" aria-hidden="true">Details hidden</b>
    </button>
  )
}
