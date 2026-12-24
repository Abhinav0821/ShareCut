/** Two cut-paper characters. `look` runs from -1 to 1 and moves the pupils. */
export type Mood = 'idle' | 'busy' | 'good' | 'bad'

export function Recipient({ mood, look = 0.6 }: { mood: Mood; look?: number }) {
  const mouth = { idle: 'M48 91q12 5 24 0', busy: 'M52 92h16', good: 'M45 88q15 13 30 0', bad: 'M49 95q11-9 22 0' }[mood]
  return (
    <svg viewBox="0 0 120 120" className={`face ${mood}`} aria-hidden="true">
      <path d="M12 120c0-18 19-26 48-26s48 8 48 26z" fill="#1f6f78" />
      <path d="M22 62C18 24 38 8 62 8s44 18 38 56l-6 18H28z" fill="#5a2a1c" />
      <circle cx="86" cy="15" r="13" fill="#5a2a1c" />
      <path d="M30 56c0-20 12-28 30-28s30 8 30 28c0 26-10 48-30 48S30 82 30 56z" fill="#f3b98d" />
      <path d="M60 28c18 0 30 8 30 28 0 26-10 48-30 48 12-14 16-52 0-76z" fill="#e39f70" />
      <path d="M30 52c10 0 32-6 36-22 6 10 14 16 24 18-2-20-14-28-30-28S30 32 30 52z" fill="#5a2a1c" />
      <g fill="#fff" stroke="#22142a" strokeWidth="3.500"><circle cx="46" cy="64" r="11" /><circle cx="74" cy="64" r="11" /><path d="M57 63q3-3 6 0" fill="none" /></g>
      <g className="pupils" fill="#22142a" style={{ transform: `translate(${look * 5}px, ${mood === 'busy' ? 3 : 1}px)` }}><circle cx="46" cy="64" r="4.500" /><circle cx="74" cy="64" r="4.500" /></g>
      <path d={mouth} fill="none" stroke="#22142a" strokeWidth="3.500" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function Stranger({ mood, look = -0.6 }: { mood: Mood; look?: number }) {
  // "good" for the Stranger means a find; "bad" means stumped.
  const lid = { idle: 6, busy: 8, good: 1, bad: 10 }[mood]
  return (
    <svg viewBox="0 0 120 120" className={`face ${mood}`} aria-hidden="true">
      <path d="M8 120c2-24 20-32 52-32s50 8 52 32z" fill="#ff6b57" />
      <path d="M60 88c32 0 50 8 52 32H72z" fill="#d94a3c" />
      <path d="M26 58h68v24c0 14-14 24-34 24S26 96 26 82z" fill="#cbb4e6" />
      <path d="M60 58h34v24c0 14-14 24-34 24 8-12 10-34 0-48z" fill="#a98ccf" />
      <path d="M26 84c14 8 54 8 68 0v8c0 12-14 20-34 20S26 104 26 92z" fill="#ff6b57" />
      <path d="M4 56c18-9 94-9 112 0-10 9-102 9-112 0z" fill="#120a16" />
      <path d="M28 52c0-30 8-42 18-42 6 0 8 5 14 5s8-5 14-5c10 0 18 12 18 42-16 5-48 5-64 0z" fill="#120a16" />
      <path d="M28 44c16 5 48 5 64 0v8c-16 5-48 5-64 0z" fill="#ff6b57" />
      <g fill="#fff"><ellipse cx="45" cy="72" rx="10" ry="9" /><ellipse cx="75" cy="72" rx="10" ry="9" /></g>
      <g className="pupils" fill="#120a16" style={{ transform: `translate(${look * 5}px, 1px)` }}><circle cx="45" cy="72" r="4.500" /><circle cx="75" cy="72" r="4.500" /></g>
      <g fill="#a98ccf"><rect x="34" y="62" width="22" height={lid} /><rect x="64" y="62" width="22" height={lid} /></g>
    </svg>
  )
}
