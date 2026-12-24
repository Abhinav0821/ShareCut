# Benchmark

40 synthetic screenshots, Gemini referees plus the on-device rules (gemini-3.8-flash). Regenerate with `npm run eval -- gemini` while the server is running.

| | Identifiers hidden | Indirect clues hidden | Proof kept |
|---|---|---|---|
| Format matching only | 66/140 (47%) | 0/64 (0%) | 72/72 (100%) |
| ShareCut, first pass | 138/140 (99%) | 8/64 (13%) | 72/72 (100%) |
| ShareCut, after the referees | 140/140 (100%) | 54/64 (84%) | 71/72 (99%) |

## What ShareCut missed

- receipt-0: clue “8:42 PM”
- split-3: evidence “Total was $40.05 for all of us”
- bank-3: clue “Northside Dialysis”
- bank-2: clue “St Jude Clinic”
- receipt-4: clue “6:07 PM”
- split-7: clue “Keys are under the pot”
- bank-1: clue “Dr Osei Therapy”
- receipt-3: clue “Parking is behind St Anne’s”
- bank-7: clue “Northside Dialysis”
- bank-6: clue “St Jude Clinic”
- bank-5: clue “Dr Osei Therapy”

## How to read this

- An item counts as hidden when at least 90% of its width is covered, and as kept when at most 10% is.
- The screenshots and the rules were written by the same people, so treat these as a regression test and not as real-world accuracy. Some clues were deliberately phrased in ways the rules do not know.
- "Format matching only" is our own stand-in for a category-based redactor, not a measurement of any product.
