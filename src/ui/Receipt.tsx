/** The landing page's demonstration: one receipt, cut a few times, then left on the finished copy. Private lines get tape, proof gets marker. */
const LINES: [text: string, amount: string, role: 'plain' | 'private' | 'proof', big?: boolean][] = [
  ['Harbour Noodle Co.', '', 'plain', true],
  ['Elm Street branch', '', 'private'],
  ['Card charged', '$24.90', 'proof'],
  ['Card charged', '$24.90', 'proof'],
  ['Maya Fernandes', '', 'private'],
  ['48 Juniper Lane, Apt 3B', '', 'private'],
]

const Copy = ({ cut }: { cut?: boolean }) => (
  <div className={cut ? 'copy cut' : 'copy'}>
    {LINES.map(([text, amount, role, big], i) => (
      <p key={i} className={`${role} ${big ? 'big' : ''}`}><span>{text}</span>{amount && <span>{amount}</span>}</p>
    ))}
  </div>
)

export function Receipt() {
  return (
    <div className="receipt" role="img" aria-label="Example: on a receipt, the name, address and branch are covered while two identical charges stay visible.">
      <div className="paper"><Copy /><Copy cut /><i className="blade" /></div>
      <b className="tag kept">Proof stays</b>
      <b className="tag gone">You’re covered</b>
    </div>
  )
}
