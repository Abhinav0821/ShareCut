/** The landing page's demonstration, in four beats: two harmless pictures, the link between them, one cover, and the point still standing. It rests on the last. */
export function PairDemo({ onTry }: { onTry: () => void }) {
  return (
    <button className="demo" onClick={onTry}
      aria-label="Try the example: a meeting notice and a duty roster together name the person who posted. One cover breaks the link, and the new time stays visible.">
      <span className="slips" aria-hidden="true">
        <span className="slip one">
          <b>Film club</b>
          <span className="point">Meeting moved to 7:30 PM</span>
          <span className="clue tape">I’m the only one opening up</span>
        </span>
        <span className="slip two">
          <b>Duty roster</b>
          <span className="clue">Opening shift, 7:30 PM</span>
          <span className="clue">Badge: Blue Fox</span>
        </span>
      </span>
      <span className="beats" aria-hidden="true">
        <span>Each looks safe alone.</span>
        <span>Together, they name who posted.</span>
        <span>One cover. The new time still shows.</span>
      </span>
    </button>
  )
}
