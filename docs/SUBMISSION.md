# Devpost submission

**Title:** ShareCut
**Tagline:** Share a screenshot, chat or PDF that still proves your point, without giving yourself away.
**Track:** AI + Cybersecurity
**Try it:** https://sharecut.onrender.com (the first load may take up to a minute)
**Code:** https://github.com/Abhinav0821/ShareCut

## Inspiration

A film club posts "The meeting moved to 7:30. I'm the only one opening up." Harmless. Its duty roster lists one opening shift at 7:30, with a badge name. Also harmless. Put them side by side and you know exactly who wrote the post.

Privacy tools look for phone numbers and emails. Neither picture needs one to give someone away. And covering everything is no answer, because then nobody can see that the meeting moved.

## What it does

You choose a screenshot, a pair, a chat or a PDF, then say who it's for and what it should show. ShareCut covers the obvious identifiers on your device and puts the result in front of two referees. **The Stranger** tries to work out who you are. **The Recipient** checks that the copy still proves your point. ShareCut negotiates between them and looks for the fewest covers that satisfy both.

**Together** is where this matters most. For the film club, ShareCut shows the two clues side by side, tests which single cover breaks the link, and confirms that the new time still stands. Rules on the device catch common patterns like duty rosters. Gemini catches ones nobody wrote a rule for: given "My flight from Lisbon lands last" and a hotel pickup list, it works out the sender's room number.

For a single screenshot, cover one of two matching charges and the Recipient objects at once. Switch from "official support" to "everyone online" and the order number disappears, because the public doesn't need it. In a group chat, choose Keep this visible, tap the message you need, and the rest is covered.

ShareCut Text does the same for a conversation you want to post in a forum or paste into an AI assistant. Each person becomes Person A, Person B and so on, consistently, and identifying details become general. You can lock a quote so its wording can't change. If an edit turns "I might approve it" into "I approved it", ShareCut flags it before you copy.

ShareCut PDF starts with a question most people never ask: did the black box work? Drawing a box over text in a PDF often leaves the words in the file, where anyone can copy them. ShareCut finds them, along with invisible text such as instructions planted for an AI reader, text cropped off the page, comments, author details, and earlier wording still stored inside. It says exactly which pages it checked and what it can't check. Then the referees review the pages together, and ShareCut builds a new, flat PDF with none of that in it.

In ID & Documents mode, choose the fields you need from an Aadhaar, PAN, passport or other document image. ShareCut builds a text-only sharing copy locally and checks the selected fields before export. The original image, portrait, signature and QR code stay out of that copy.

## Who it's for

Anyone who sends screenshots to support, colleagues, friends or the internet, or a payslip or bank statement to a landlord. There is no account to create, and it works on phones and laptops.

## How we built it

- OCR runs in the browser with Tesseract. A detector labels every word it reads.
- Referees receive a structured draft in which covered regions are null, so they cannot see or leak them.
- For each inference, ShareCut covers one suspected clue and attacks again to see which clue caused it. A weighted set cover then picks the cheapest cuts, and evidence the Recipient relies on is protected.
- For a pair, both referees see the visible words of both images. A cover is suggested only after a fresh attack shows that the link is gone.
- For text, an on-device comparison lines up each edit with the original and looks at certainty, denial, tense, conditions, amounts, time and who is meant. Gemini adds a second opinion and suggests vaguer wording, after the user reviews the exact text. ShareCut replaces recognised names in that preview, even in locked quotes.
- For PDFs, we apply the same idea to the file itself. We draw each page with and without its text, and any word that makes no difference to the picture is hidden. That catches black boxes, white text and covered scans with one test. The clean copy is written byte by byte and then opened again to confirm that only pictures are inside.
- The finished picture goes through OCR again as a last check.
- The referees have two engines: rules that run on the device, and Gemini 3.8 Flash with structured outputs. Gemini only ever receives visible words, after the user has reviewed them.

## Results

In our earlier benchmark on 40 synthetic screenshots, the Gemini referees hid 100% of direct identifiers and 84% of indirect clues, and kept 71 of 72 pieces of proof. The free on-device referees hid 99% and 69%, and kept all 72. A format matcher we wrote for comparison hid 47% and 0%. We made the test set ourselves, so this shows the mechanism works, not how it performs on every real screenshot. All misses are listed in the repository. These results predate the document, text and PDF modes and the updated verification checks.

## Challenges

- Not claiming too much. Our first PDF report spoke for the whole file after checking ten of its thirty pages, and missed an old account number whose digits had only been rearranged. The report now names the pages it checked, compares old wording in order, and lists what it didn't look at.
- Deciding what to cut. A referee often names several clues when only one matters, so we test each one.
- Not every hidden word is a leak. Scanned PDFs carry an invisible copy of their text for searching, and flagging it would bury the real problems. We compare it with what OCR reads on the page and report only what the reader can't see.
- OCR sees letters inside solid black boxes. Our read-back check first raised false alarms, so it now looks for the original value anywhere in the picture.

## What's next

One review across everything you are about to send. A screenshot and a PDF can identify someone together, just as two screenshots can. After that: more languages, better handling of faces, and a benchmark built from other people's screenshots.

## Built with

React, TypeScript, Vite, Hono, Tesseract.js, PDF.js, ZXing, Gemini API
