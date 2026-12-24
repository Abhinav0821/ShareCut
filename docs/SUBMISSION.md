# Devpost submission

**Title:** ShareCut
**Tagline:** Share a screenshot that still proves your point, without giving yourself away.
**Track:** AI + Cybersecurity
**Try it:** https://sharecut.onrender.com (the first load may take up to a minute)
**Code:** https://github.com/Abhinav0821/ShareCut

## Inspiration

Support asks for a screenshot. You hide your name and address, and send it. The branch name, the delivery time and "leave at the blue gate" are still there, and together they say where you live and when you're home. Or you hide too much, and support writes back asking what the problem was.

## What it does

You paste a screenshot, then say who it's for and what it should show. ShareCut hides the obvious identifiers on your device and puts the result in front of two referees. The Stranger tries to work out who you are. The Recipient checks that the copy still proves your claim. ShareCut negotiates between them and looks for the fewest cuts that satisfy both.

For a group chat, choose Keep this visible and tap the message announcing the new meetup time. The rest of the screenshot is covered. Tap a cover to preview what someone could learn if you removed it.

Two screenshots can each look safe and still give someone away as a pair. In ShareCut Together, one says "I'm the only one opening up" and the other is a roster with a single opening shift at that time. ShareCut shows the two clues side by side, suggests the one cover that breaks the link, and checks that the new meeting time still stands.

ShareCut Text does the same for a conversation you want to post in a forum or paste into an AI assistant. Each person becomes Person A, Person B and so on, consistently, and identifying details become general. You can lock a quote so its wording can't change. If an edit turns "I might approve it" into "I approved it", ShareCut flags it before you copy.

In ID & Documents mode, choose the fields you need from an Aadhaar, PAN, passport or other document image. ShareCut builds a text-only sharing copy locally and checks the selected fields before export. The original image, portrait, signature and QR code stay out of that copy.

Cover one of the two charges by hand and the Recipient objects at once. Switch from "official support" to "everyone online" and the order number disappears, because the public doesn't need it.

## Who it's for

Anyone who sends screenshots to support, colleagues, friends or the internet. There is no account to create, and it works on phones and laptops.

## How we built it

- OCR runs in the browser with Tesseract. A detector labels every word it reads.
- Referees receive a structured draft in which covered regions are null, so they cannot see or leak them.
- For each inference, ShareCut covers one suspected clue and attacks again to see which clue caused it. A weighted set cover then picks the cheapest cuts, and evidence the Recipient relies on is protected.
- For a pair, both referees see the visible words of both images. A cover is suggested only after a fresh attack shows that the link is gone.
- For text, an on-device comparison lines up each edit with the original and looks at certainty, denial, tense, conditions, amounts, time and who is meant. Gemini adds a second opinion and suggests vaguer wording, after the user reviews the exact text. ShareCut replaces recognised names in that preview, even in locked quotes.
- The finished picture goes through OCR again as a last check.
- The referees have two engines: rules that run on the device, and Gemini 3.8 Flash with structured outputs. Gemini only ever receives visible words, after the user has reviewed them.

## Results

In our earlier benchmark on 40 synthetic screenshots, the Gemini referees hid 100% of direct identifiers and 84% of indirect clues, and kept 71 of 72 pieces of proof. The free on-device referees hid 99% and 69%, and kept all 72. A format matcher we wrote for comparison hid 47% and 0%. We made the test set ourselves, so this shows the mechanism works, not how it performs on every real screenshot. All misses are listed in the repository. These results predate the document mode and updated verification checks.

## Challenges

- Deciding what to cut. A referee often names several clues when only one matters, so we test each one.
- OCR sees letters inside solid black boxes. Our read-back check first raised false alarms, so it now looks for the original value anywhere in the picture.

## What's next

More languages, multi-page PDFs, better handling of faces, and a benchmark built from other people's screenshots.

## Built with

React, TypeScript, Vite, Hono, Tesseract.js, ZXing, Gemini API
