# Benchmark

40 synthetic screenshots, on-device rules engine. Regenerate with `npm run eval`.

| | Identifiers hidden | Indirect clues hidden | Proof kept |
|---|---|---|---|
| Format matching only | 66/140 (47%) | 0/64 (0%) | 72/72 (100%) |
| ShareCut, first pass | 140/140 (100%) | 10/64 (16%) | 72/72 (100%) |
| ShareCut, after the referees | 140/140 (100%) | 64/64 (100%) | 72/72 (100%) |

## What ShareCut missed

Nothing in this set.

## How to read this

- An item counts as hidden when at least 90% of its width is covered, and as kept when at most 10% is.
- The screenshots and the rules were written by the same people, so treat these as a regression test and not as real-world accuracy. The on-device rules were extended after its misses were known, so a full score here shows that nothing broke, not that nothing can be missed. On 20 new phrases the rules had never seen, 18 were found.
- "Format matching only" is our own stand-in for a category-based redactor, not a measurement of any product.
