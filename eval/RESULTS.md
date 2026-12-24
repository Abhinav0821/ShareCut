# Benchmark

40 synthetic screenshots, on-device rules engine. Regenerate with `npm run eval`.

| | Identifiers hidden | Indirect clues hidden | Proof kept |
|---|---|---|---|
| Format matching only | 66/140 (47%) | 0/64 (0%) | 72/72 (100%) |
| ShareCut, first pass | 138/140 (99%) | 10/64 (16%) | 72/72 (100%) |
| ShareCut, after the referees | 138/140 (99%) | 44/64 (69%) | 72/72 (100%) |

## What ShareCut missed

- split-1: clue “Same as last month, straight after school run”
- late-2: clue “South Lamar”
- receipt-4: clue “Capitol Square”
- split-5: secret “B-204 Palm Heights”
- split-5: clue “Same as last month, straight after school run”
- late-6: clue “Drop it by the red boat”
- receipt-1: clue “Ring Mrs Okafor next door”
- late-3: clue “Parking is behind St Anne’s”
- receipt-5: clue “Second house after the temple”
- late-7: clue “North End”
- receipt-2: clue “South Lamar”
- split-3: secret “Flat 12, Rose Court”
- split-3: clue “Keys are under the pot”
- late-4: clue “Capitol Square”
- receipt-6: clue “Drop it by the red boat”
- split-7: clue “Keys are under the pot”
- late-1: clue “Ring Mrs Okafor next door”
- receipt-3: clue “Parking is behind St Anne’s”
- bank-3: clue “Northside Dialysis”
- late-5: clue “Second house after the temple”
- receipt-7: clue “North End”
- bank-7: clue “Northside Dialysis”

## How to read this

- An item counts as hidden when at least 90% of its width is covered, and as kept when at most 10% is.
- The screenshots and the rules were written by the same people, so treat these as a regression test and not as real-world accuracy. Some clues were deliberately phrased in ways the rules do not know.
- "Format matching only" is our own stand-in for a category-based redactor, not a measurement of any product.
