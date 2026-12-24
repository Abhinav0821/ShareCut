/** The landing page's demonstration: one chat, cut a few times, then left on the finished copy. Private lines get tape, proof gets marker. */
const LINES: [text: string, amount: string, role: 'plain' | 'private' | 'proof', big?: boolean][] = [
  ['Weekend meetup', '', 'plain', true],
  ['Maya Fernandes', '', 'private'],
  ['The meetup moved to 7 PM.', '', 'proof'],
  ['Use the gate by my apartment.', '', 'private'],
  ['Door code is 7734', '', 'private'],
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
    <div className="receipt" role="img" aria-label="Example: the meetup time stays visible while the name, location and door code are covered.">
      <div className="paper"><Copy /><Copy cut /><i className="blade" /></div>
      <b className="tag kept">Proof stays</b>
      <b className="tag gone">Details hidden</b>
    </div>
  )
}
