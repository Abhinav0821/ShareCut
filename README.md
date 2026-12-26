# ShareCut

**Show the proof. Keep the rest.**

**Try it: https://sharecut.onrender.com** (the first load may take up to a minute while the free server wakes up)

![Two screenshots that are harmless alone identify the sender together. One cover breaks the link.](docs/together.png)

Each of these two screenshots looks safe. Together they show who wrote the post. ShareCut finds that link, tests which single cover breaks it, and checks that the new meeting time still stands.

Paste a screenshot, say who it is for and what it should show, and get a copy that still makes your point without giving you away.

**Keep this visible** lets you pick the lines to share in a chat, email, post, schedule or error report. Tap a cover to see the reason and preview the effect of restoring it locally. For an ID or document image, choose **Cover an ID** on the home page..

In document mode, the browser reads text, checks for QR codes and barcodes, and builds a new PNG from only the selected text. No original pixels are copied. The Aadhaar, PAN and passport presets recognize common fields, with a generic option for other documents. Long numbers are only offered as their last four digits, with a warning if an Aadhaar check digit does not fit. Review the selected text against the original before saving. This is a sharing copy, not a credential or a substitute for official verification.

## ShareCut Together

**Choose files** opens two screenshots as a pair, or use **Add a file** in the editor. The **Two pictures** example demonstrates a club announcement and a volunteer roster. A lone opening shift and the same time can connect a speaker to a roster entry even after their phone number is covered.

Both screenshots use one audience and one claim. **Review link** shows the relevant parts side by side. Preview a proposed cover, apply it or leave the images as they are. ShareCut tests possible covers against the visible clues and protects evidence cited by the Recipient. Undo restores the previous edit. For a link the device rules do not know, open [trip-chat.png](docs/demo/trip-chat.png) and [hotel-pickups.png](docs/demo/hotel-pickups.png). The rules find nothing. Gemini usually works out the sender's room number, and one cover breaks the link.

**Copy both** and **Save both** produce one PNG with the first screenshot above the second.

The local rules check matching solo shifts, repeated references, several unusual words in common, and the same wallpaper behind two chats. One payment that appears on both a receipt and a statement does not count as a double charge. Gemini can reason about other connections after you review the visible words for each image. OCR and export checks run on-device. Check the result yourself, especially when dates, names or small text are unclear. ID documents use their separate local workflow.

## ShareCut Text

Choose **Paste a chat**, or paste a conversation anywhere on the home page, to share a chat as text. The **A chat** example opens a sample. It reads WhatsApp, Slack, Teams and Discord copies, `.txt` exports and plain `Name: message` lines.

- **People stay distinct.** "Maya Rao", "Maya" and "Maya's" all become the same Person A. If two people are called Maya, the copy says "Person A or Person B" and does not guess. You can rename anyone, for example to "Tenant".
- **Details become general.** Phone numbers, emails, codes, references, addresses, schools, workplaces and ages turn into labels such as [phone] or [school]. Amounts, dates and times in messages stay, because the point may depend on them. Words that might be names are listed for you to decide.
- **Quotes can be locked.** A locked message keeps every character. If a name is inside it, ShareCut says so and offers to replace only the name.
- **Changes of meaning are flagged.** Edit a message and it is compared with the original, side by side. Turning "I might approve it" into "I approved it" is flagged as you type and again before you copy. The rules look at certainty, denial, tense, conditions, amounts, time, order and who is meant.
- **Gaps are visible.** Leaving out a message puts "[1 message left out]" in the copy.

Everything above runs on the device. Gemini is optional. ShareCut replaces recognised names in the Gemini preview, including in locked quotes and your own point. Review the preview for missed details. Changed drafts require fresh approval. Its Stranger suggests vaguer wording for clues that survive, and its Recipient looks for subtler shifts of meaning.

## ShareCut PDF

Open a PDF with **Choose files**, or drop it on the home page. The **A PDF** example opens a payslip that was "redacted" by drawing a black box; the same file is in [docs/sample-payslip.pdf](docs/sample-payslip.pdf).

**First it checks the file.** What a PDF contains and what it shows can differ. ShareCut draws each page with and without its text. A word whose removal changes nothing on the page is hidden, and ShareCut shows it to you:

- words under a box, a picture or a printed label, and scans with a shape drawn on top
- text in the colour of the page, including instructions written for an AI that reads the file
- text outside the edge of a cropped page
- wording from an earlier version left inside the file, compared in order, so a rearranged account number or two swapped amounts still show up
- comments, hidden form fields, attached files, links, and details such as the author

The unseen search text of an ordinary scan is recognised and not reported.

**Then it makes a clean copy.** Pick who it is for, such as a landlord or bank, and what it should show. The referees read all pages together, so a job title on page 1 and a workplace on page 2 count as one clue. Covering a detail covers it on every page, and pages can be left out. **Save PDF** builds a new file with one flat picture per page, then opens that file to confirm that it has no text, comments or author.

A password is used once, on the device. Long files are checked ten pages at a time, and the report names the pages it checked and the ones it did not. The copy has no selectable text, and a digital signature does not survive.

## ShareCut Mix

What gives you away is often split between files of different kinds. Pick several files with **Choose files**, drop several files at once, or use **Add a file** and **Paste a chat** in a review that is already open. Pictures, PDFs and chats are then checked as one set, up to ten pages in total.

![A payslip and a chat with no names in them still identify the sender together](docs/mix.png)

The **A mix** example opens three things for one anonymous post about pay: a payslip with the name covered, a team chat and a screenshot of the forum. Nothing on screen says whose payslip it is. But somebody in the chat says "I'm the only night baker at Elm Street now", and the payslip says Night baker, Elm Street. ShareCut finds that link, tests which cover breaks it, and keeps the pay readable.

- Each PDF gets the full check for hidden text. In the sample, the covered name is still inside the file.
- People in a chat are replaced before anything else happens. Letters continue from one chat to the next, so two different people are never both Person A.
- Covering a detail covers it in every file. Any page can be left out, and adding a file keeps the covers you already chose.
- **Get files** makes a clean copy of each file: pictures as PNG, PDFs as flat PDFs, chats as text. They get new names, because a file name can hold your name too.

Open a PDF that needs a password, or has more than ten pages, first and then add the other files. ID documents keep their separate workflow.

On Android, an installed ShareCut also appears in the share menu for pictures, PDFs and text. Browsers on iPhone do not support that.

## The problem

People share screenshots to prove things: a double charge, a crash, what somebody said. Redaction tools look for formats such as emails and phone numbers. That leaves two gaps:

1. **What is left still talks.** Hide the name and address on a delivery receipt, and the branch name, the delivery time and "leave at the blue gate" still say where someone lives and when they are home.
2. **Covering too much ruins the point.** Hide one of two matching charges and support can no longer see the problem.

## How it works

Two referees read the covered copy. Neither sees what is under a cover.

- **The Stranger** tries to work out who you are, where you live and what could be used against you.
- **The Recipient** decides whether the copy still proves your claim.

ShareCut negotiates between them:

![Architecture](docs/architecture.svg)

1. **Read.** Tesseract runs in the browser. A detector places every word it reads in one labelled region: name, address, order number, amount, error and so on. Photo-like areas are flagged too, because OCR cannot vouch for them. In a chat, the messages, the contact and sent photos are found by their shapes, so wallpaper is not mistaken for a photo; **Hide wallpaper** removes it. A name next to a phone number is covered, even if the number is already partly masked. Currency signs are compared by shape, because the OCR data has no ₹. A payment marked as failed, pending or refunded is no proof of payment, even if that is written on another line, and ShareCut warns you if your copy leaves it out.
2. **First pass.** Identifiers are covered on the device, depending on the audience, before any referee looks.
3. **Attack and judge.** Both referees answer at the same time.
4. **Probe.** For each inference, ShareCut covers one suspected clue and attacks again. If the inference disappears, that clue was the cause. It then picks the cheapest set of cuts that works, and never cuts something the proof relies on.
5. **Repeat** for up to four rounds, then hand back any cut that proved unnecessary.
6. **Read back.** The finished image is read again to check that the proof is legible and that no covered identifier can still be read elsewhere in the picture. Anything still uncertain, such as an unreadable contact, currency sign or message, is shown next to the copy button with a close-up to check.

If the proof itself is revealing, such as an order number support needs, ShareCut says so and leaves the choice to you. A referee can never uncover a name, address, phone number, card or key.

## Two engines, one interface

| | On this device (default) | Gemini |
|---|---|---|
| Referees | Rules for how scraps combine into facts | Two separate Gemini 3.8 Flash prompts with structured output. The Stranger also gets the on-device rules |
| Sent off the device | Nothing | Reviewed visible words, region labels, audience, claim and selected IDs |
| Needs a key | No | Yes, on the server |
| Good at | Common receipts, errors and chats | Unusual wording, claims in your own words |

## Privacy you can check

- The screenshot or PDF is never uploaded, in either mode. There is no upload endpoint. A file from the share menu is handed over on the phone and removed as soon as the page opens it.
- Hidden text found in a PDF is shown only to you. It is never part of what Gemini receives.
- The page's Content Security Policy only allows connections to its own server. OCR files, the PDF reader and fonts are self-hosted.
- Covered words are replaced by `null` before a request is built. The server separately rejects drafts containing an email, full card number or API key.
- The server does not log or store drafts. Gemini's answers stay in memory for 10 minutes so repeated questions are not asked twice.
- Exports are redrawn with solid boxes, which also drops metadata such as GPS.
- Screenshot text is treated as data in the prompts, and any region a model cites is checked against what it could see.

With Gemini, requests go to Google through the paid API tier, whose terms say content is not used to improve its products. Google may keep requests for a limited time to check for abuse.

## Results

The earlier benchmark covers 40 synthetic screenshots from the receipt, delivery, chat, banking and error flows. The table is from before the on-device rules were extended with its misses. They now hide everything in this set, which makes it a regression test; on 20 new phrases they had never seen, they found 18. The latest runs are in [eval/RESULTS.md](eval/RESULTS.md) (on-device) and [eval/RESULTS-GEMINI.md](eval/RESULTS-GEMINI.md).

| | Identifiers hidden | Indirect clues hidden | Proof kept |
|---|---|---|---|
| Format matching only | 47% | 0% | 100% |
| ShareCut, first pass | 99% | 13% | 100% |
| ShareCut, on-device referees | 99% | 69% | 100% |
| ShareCut, Gemini referees | 100% | 84% | 99% |

We wrote both the screenshots and the rules, so this is a regression test and not a measure of real-world accuracy. The format matcher is our own stand-in, not a commercial product. Gemini's answers vary, so its row is one run. We chose the model by comparing three on the first 10 of these screenshots.

## Run it

Needs Node 22 or newer.

```sh
npm install
npm run build
npm start          # http://localhost:8787
```

To turn on the Gemini referees, copy `.env.example` to `.env` and set `GEMINI_API_KEY`. `DAILY_BUDGET_USD` and `TOTAL_BUDGET_USD` stop the server from asking Gemini once either is spent; the on-device referees keep working. If one Gemini model stalls, the server moves to the next in `SHARECUT_MODELS`. The counter restarts if the host wipes the disk, so set a spend cap with Google too.

```sh
npm run dev        # live reload
npm test           # unit, negotiation, server and SDK tests
npm run eval       # on-device benchmark, needs Google Chrome
npm run eval -- gemini   # Gemini benchmark, needs a running server and costs roughly $0.50
```

To deploy on Render, create a Blueprint from this repository. `render.yaml` holds the settings.

## Limits

- A clean result means *our* Stranger found nothing. It is not a guarantee.
- The on-device rules know many ways of giving away a home, a key, a routine or an illness, but not all. Of 20 new phrases they had never seen, 18 were found; the rules now include those too, so the on-device benchmark is a regression test and not a score.
- OCR reads English and Hindi and can miss faint, tiny or decorative text. Text it misses is not covered, so look before you send.
- Hindi is read on the device too, with data that is fetched only when a picture seems to hold some. Labelled details, numbers, addresses, common names, surnames and titles such as श्री are found. Other names need a tap, and the on-device Stranger does not follow indirect clues in Hindi.
- Lines of a bordered table are ignored while reading. On a tilted scan they can still spoil an amount, which is then marked "Check currency".
- Chats are recognised by flat bubbles with a time in them. Bubbles with gradients, or without times, are read like any other picture.
- In a chat screenshot, a name in small letters is found if it is in the title, is a common first name, or stands where names do, as in "spoke to…". Others need a tap. Some ordinary but rare words may be asked about.
- ShareCut Text reads English. Its meaning check knows common function words and will miss sarcasm, idiom and subtle shifts, so read the result once. Nicknames and unusual names may need a tap.
- The PDF check compares pictures of the page, so very unusual files can fool it. It does not look for scripts, and it checks only the pages you open. Up to three earlier versions are compared, by their text and not their pictures.
- In a mixed set, the device rules compare labelled facts (job, workplace, start date), shared references and duty rosters. Links put in other words need Gemini, and a mixed review makes more Gemini calls than a single picture.
- Gemini checks up to 600 pieces of text at once. For more than that, leave out the pages you don't need or use the on-device rules.
- Faces and photos are covered as whole areas when detected, and grey images can be missed. QR codes and barcodes are covered too, but one with a decorated or dark design can be missed.
- With a claim in your own words, the on-device Recipient can only match keywords.

## Layout

```
src/lib     detection, referees, negotiation, rendering
src/lib/text  reading chats, replacing people, comparing meaning
src/lib/pdf   reading PDFs, finding hidden text, writing the clean copy
src/ui      the interface
server      Hono API, Gemini referees, limits and budget
shared      types, schemas and patterns used on both sides
eval        benchmark
tests       tests
```

Built with React, Vite, Hono, Tesseract.js, PDF.js, ZXing and the Google Gen AI SDK. The code was written with help from Claude Code.
