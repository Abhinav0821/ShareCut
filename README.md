# ShareCut

**Show the proof. Keep the rest.**

**Try it: https://sharecut.onrender.com** (the first load may take up to a minute while the free server wakes up)

Paste a screenshot, say who it is for and what it should show, and get a copy that still makes your point without giving you away.

**Keep this visible** lets you pick the lines to share in a chat, email, post, schedule or error report. Tap a cover to see the reason and preview the effect of restoring it locally. For an ID or document image, choose **ID & Documents** on the home screen.

In document mode, the browser reads text, checks for QR codes and barcodes, and builds a new PNG from only the selected text. No original pixels are copied. The Aadhaar, PAN and passport presets recognize common fields, with a generic option for other documents. Review the selected text against the original before saving. This is a sharing copy, not a credential or a substitute for official verification.

## ShareCut Together

Choose **ShareCut Together** to open two screenshots, or use **Add another screenshot** in the editor. **Try a pair** demonstrates a club announcement and a volunteer roster. A lone opening shift and the same time can connect a speaker to a roster entry even after their phone number is covered.

Both screenshots use one audience and one claim. **Review link** shows the relevant parts side by side. Preview a proposed cover, apply it or leave the images as they are. ShareCut tests possible covers against the visible clues and protects evidence cited by the Recipient. Undo restores the previous edit. **Copy both** and **Save both** produce one PNG with the first screenshot above the second.

The local rules check matching solo shifts and repeated references. One payment that appears on both a receipt and a statement does not count as a double charge. Gemini can reason about other connections after you review the visible words for each image. OCR and export checks run on-device. Check the result yourself, especially when dates, names or small text are unclear. ID documents use their separate local workflow.

## ShareCut Text

Choose **ShareCut Text**, or paste a conversation on the home page, to share a chat as text. **Try a chat** opens a sample. It reads WhatsApp, Slack, Teams and Discord copies, `.txt` exports and plain `Name: message` lines.

- **People stay distinct.** "Maya Rao", "Maya" and "Maya's" all become the same Person A. If two people are called Maya, the copy says "Person A or Person B" and does not guess. You can rename anyone, for example to "Tenant".
- **Details become general.** Phone numbers, emails, codes, references, addresses, schools, workplaces and ages turn into labels such as [phone] or [school]. Amounts, dates and times in messages stay, because the point may depend on them. Words that might be names are listed for you to decide.
- **Quotes can be locked.** A locked message keeps every character. If a name is inside it, ShareCut says so and offers to replace only the name.
- **Changes of meaning are flagged.** Edit a message and it is compared with the original, side by side. Turning "I might approve it" into "I approved it" is flagged as you type and again before you copy. The rules look at certainty, denial, tense, conditions, amounts, time, order and who is meant.
- **Gaps are visible.** Leaving out a message puts "[1 message left out]" in the copy.

Everything above runs on the device. Gemini is optional. ShareCut replaces recognised names in the Gemini preview, including in locked quotes and your own point. Review the preview for missed details. Changed drafts require fresh approval. Its Stranger suggests vaguer wording for clues that survive, and its Recipient looks for subtler shifts of meaning.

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

1. **Read.** Tesseract runs in the browser. A detector places every word it reads in one labelled region: name, address, order number, amount, error and so on. Photo-like areas are flagged too, because OCR cannot vouch for them.
2. **First pass.** Identifiers are covered on the device, depending on the audience, before any referee looks.
3. **Attack and judge.** Both referees answer at the same time.
4. **Probe.** For each inference, ShareCut covers one suspected clue and attacks again. If the inference disappears, that clue was the cause. It then picks the cheapest set of cuts that works, and never cuts something the proof relies on.
5. **Repeat** for up to four rounds, then hand back any cut that proved unnecessary.
6. **Read back.** The finished image is read again to check that the proof is legible and that no covered identifier can still be read elsewhere in the picture.

If the proof itself is revealing, such as an order number support needs, ShareCut says so and leaves the choice to you. A referee can never uncover a name, address, phone number, card or key.

## Two engines, one interface

| | On this device (default) | Gemini |
|---|---|---|
| Referees | Rules for how scraps combine into facts | Two separate Gemini 3.8 Flash prompts with structured output. The Stranger also gets the on-device rules |
| Sent off the device | Nothing | Reviewed visible words, region labels, audience, claim and selected IDs |
| Needs a key | No | Yes, on the server |
| Good at | Common receipts, errors and chats | Unusual wording, claims in your own words |

## Privacy you can check

- The screenshot is never uploaded, in either mode. There is no upload endpoint.
- The page's Content Security Policy only allows connections to its own server. OCR files and fonts are self-hosted.
- Covered words are replaced by `null` before a request is built. The server separately rejects drafts containing an email, full card number or API key.
- The server does not log or store drafts. Gemini's answers stay in memory for 10 minutes so repeated questions are not asked twice.
- Exports are redrawn with solid boxes, which also drops metadata such as GPS.
- Screenshot text is treated as data in the prompts, and any region a model cites is checked against what it could see.

With Gemini, requests go to Google through the paid API tier, whose terms say content is not used to improve its products. Google may keep requests for a limited time to check for abuse.

## Results

The earlier benchmark covers 40 synthetic screenshots from the receipt, delivery, chat, banking and error flows. It predates document mode and the latest verification changes. Every miss is listed in [eval/RESULTS.md](eval/RESULTS.md) (on-device) and [eval/RESULTS-GEMINI.md](eval/RESULTS-GEMINI.md).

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
- OCR is English only and can miss faint, tiny or decorative text. Text it misses is not covered, so look before you send.
- ShareCut Text reads English. Its meaning check knows common function words and will miss sarcasm, idiom and subtle shifts, so read the result once. Nicknames and unusual names may need a tap.
- Faces and photos are covered as whole areas when detected, and grey images can be missed.
- With a claim in your own words, the on-device Recipient can only match keywords.

## Layout

```
src/lib     detection, referees, negotiation, rendering
src/lib/text  reading chats, replacing people, comparing meaning
src/ui      the interface
server      Hono API, Gemini referees, limits and budget
shared      types, schemas and patterns used on both sides
eval        benchmark
tests       tests
```

Built with React, Vite, Hono, Tesseract.js, ZXing and the Google Gen AI SDK. The code was written with help from Claude Code.
