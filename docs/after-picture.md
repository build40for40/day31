# After picture from the face map

## Decision (14 December 2026)

Samira chose **dark circles only**. It ships as an opt-in, on device illustration beside the plan (`apps/landing/src/components/AfterPicture.tsx`):

- Nothing is drawn until the person taps "Show me an illustration", and "Hide it" puts it away. Only offered when there is a scan photo and a dark circles step at tier 0 to 2 that is not flagged for a professional.
- The renderer draws dark circles and nothing else. Every other concern is skipped as `not-shown-honestly`, even with gentle steps, because the spike found them invisible, filter like or unsafe.
- The photo never leaves the device. The face map is found on the still with MediaPipe in the browser.
- The generative (Gemini) route and prompt were removed. Sending a face photo to a third party needs its own decision.
- Still to check before trusting it widely: real phones and webcams, deeper skin tones on real photos, glasses and hair over the face.

What follows is the original spike report. Where it describes the other concerns or approach B, that code is gone.

## Feasibility spike

Day 31, 14 December 2026. Branch `after-picture-spike`. This is a spike: the report matters as much as the code.

**The question:** once someone has picked concern areas and agreed a plan from the tiered ladder, can we render an after picture that reflects what that plan could realistically do for those areas, using the face map (478 MediaPipe points)?

**Short answer:** yes, for a small, honest subset, as a subtle local illustration. Not for everything, not dramatically, and not by a generative model unless the owner and Jade accept the privacy and drift risks. Details and the recommendation are at the end.

## What was built

| Piece | Where |
| --- | --- |
| Approach A, local renderer (pure TypeScript, no DOM) | `apps/landing/src/lib/afterPicture/` |
| Dev only page with before/after reveal, hide button, mask overlay, side by side and amplified difference | `apps/landing/src/dev/AfterPictureDev.tsx`, open `/day31/?afterpicture=1` under `pnpm dev` |
| Approach B scaffold (removed, see the decision above) | none |
| Face map fixture for the repo's own stock portrait | `src/lib/afterPicture/fixtures/portrait-landmarks.json` |
| Tests | New test files for strength, regions, render and invariants, the generative prompt and gate, and the Worker route (mock model); the landing suite is 131 tests, all green |

The dev page is gated on `import.meta.env.DEV`, so it is not in the production bundle (checked: the built assets contain no trace of it). Nothing is wired into the default flow. The Worker route answers 404 unless `AFTER_PICTURE_ENABLED` is `"true"`, which is set nowhere.

Evidence screenshots (stock portrait only, metadata stripped) are in `docs/after-picture/`.

## How the plan becomes a picture

`strengthsFromPlan(plan, catalogue, concerns)` in `strength.ts`:

- Only steps at tier 0 to 2 count. Tier 3 steps and tier 4 (education only) never draw anything. If a concern has tier 0 to 2 steps and a tier 3 step, only the home steps decide the picture.
- Strength per concern = tier weight (0: 0.30, 1: 0.55, 2: 0.85) times a time factor, `checkInAfterDays / daysToChange` of the step, clamped to 0.15 to 1. So a slow step (retinol, 84 days) shows less at the plan's 42 day check-in than a fast one. The strongest step wins, steps never add up, and the cap is 0.85.
- A concern with `seeAProfessional` is skipped (reason `medical`). A plan with nothing left is refused and **no image field exists** on the result.
- Hollowness, sagging skin and neck and chest are never drawn (see below).

Real catalogue note worth knowing: `buildPlan` always adds one cheap tier 1 product to a plan that starts at tier 0, so a "habits" plan in practice has the same strength as an "everyday products" plan. That is the plan's honesty, not the picture's. A habits-only plan (built by hand in tests) is weaker, as it should be.

## Approach A: local, landmark driven

### What the face map actually gives us

Masks are built from the landmark index loops (`regions.ts`):

- **Skin**: face oval pulled in 3.5 percent, minus grown eye, brow and lip loops, feathered.
- **Under eyes**: a band following each lower lid, starting just below the lash line and reaching about half an eye width down, tapered at the ends, aimed towards the mouth so it follows head roll.
- **Cheeks, forehead**: skin masks cut by height (brow top, eye bottom, mouth top). Crude: the cheek band includes the nose.
- **Nasolabial**: a soft stripe from nostril wing to mouth corner.
- **Neck and chest: not available.** The mesh ends at the chin. A test asserts every mask is zero below the chin. Neck and chest cannot be rendered from these points, full stop.

What the points do not give: where the actual shadow, pigment, redness or lines are (that is in the pixels, not the mesh), hair or glasses over the face, or anything about lighting. Masks sit where the anatomy usually is, not where the concern is. The mask screenshot (`masks-from-landmarks.jpg`) shows this: sensible placement, but the under eye band is small and the cheek band is a rectangle-ish stripe.

### What each effect does (CIELAB, `effects.ts`)

Every effect only moves a pixel towards the person's own skin and never towards a lighter shade.

| Concern | Effect | Guard rails |
| --- | --- | --- |
| dark-circles | In the under eye band, lift only pixels darker than the cheek median, towards it, never past it. Move a/b toward the cheek's colour. | Capped at 7 L units at full strength. Pixels far darker than their neighbours (lashes, liner, moles) are left alone. A first version lifted eyeliner; the detail guard fixed that. |
| uneven-tone | Band pass (not low pass) on a/b to reduce blotches, and raise only dark patches. | Lighting gradients are left alone. Dark patches rise at most by their own depth, so no overshoot. |
| breakouts | Reduce the excess of the a channel (redness) over surrounding skin. | Brightness and texture untouched. |
| dry-skin | A little less fine texture on cheeks and forehead, soft sheen only on pixels already above the median. | Median brightness untouched. |
| dull-skin | A touch more chroma around the person's own colour plus local contrast. | Chroma scaled from their own median. |
| fine-lines | Soften a mid frequency band on forehead, under eyes and nasolabial. | Capped at 35 percent of that band. |

### Safety invariants (`invariants.ts`, run on every render)

If any fails, the picture is thrown away (`invariant-failed`):

- Median skin L may not rise more than 0.5, nor fall more than 3.
- Median skin colour (a, b) may not move more than 1.5.
- No pixel in the face moves more than 9 dE. The renderer also clamps each pixel to 7.5 dE and re-checks after the RGB conversion, because colours near the gamut edge overshot (a real bug found in the browser: 11.8 dE on dull-skin at tier 2 before the second clamp).
- Zero pixels outside the face box change (bit identical).
- Landmarks: pixels never move in A, so this is trivially true, but the dev page re-runs MediaPipe on the output and reports the shift (0.2 to 0.4 percent of face width, which is detection noise on a near identical image; the tolerance is 1 percent). The same check is the gate for approach B.
- A final step subtracts any rise in the median L, so overall skin never lightens. Tests run this on light, medium and deep synthetic skin at tiers 0, 1 and 2 with all six concerns.

### Measured effect size (stock portrait with painted test concerns, one concern at a time, mean and max change in dE over pixels that moved)

| Concern | Tier 0 | Tier 1 | Tier 2 |
| --- | --- | --- | --- |
| dry-skin | 0.5 / 1.2 | 0.9 / 2.0 | 1.2 / 3.1 |
| dull-skin | 0.5 / 4.7 | 0.7 / 7.9 | (refused before the second clamp) |
| dark-circles | 0.9 / 1.9 | 1.5 / 3.4 | 2.1 / 5.2 |
| uneven-tone | 0.9 / 3.9 | 1.4 / 7.1 | 2.0 / 7.8 |
| breakouts | 0.7 / 1.5 | 0.9 / 2.5 | 1.1 / 4.0 |
| fine-lines | 0.5 / 0.9 | 0.5 / 1.5 | 0.5 / 2.3 |

Time scaling works: every concern grows with tier. For scale, about 1 dE is barely noticeable side by side and 2 to 3 is visible only when you look for it.

### Honest verdict on realism, concern by concern

I looked at before, after and an amplified difference map on desktop and at 390px wide, on the stock portrait (deep brown skin) with and without painted test concerns (shadowed under eyes, red cheek patches, blotches; clearly artificial, generated by `synthetic.ts` for this).

- **dark circles: the best of the set, and believable.** On painted shadows the under eyes ease towards the cheek colour with no white patches and nothing lighter than the cheek. But it needs a real shadow to act on: on the clean stock portrait there is almost nothing to change. It cannot tell pigment from structural shadow from a bad light, so it will "fix" a shadow caused by an overhead lamp as readily as a real dark circle. And the lift is capped at a few L units, so it is a hint, not a transformation.
- **breakouts (redness): believable on the painted red cheek patch**, which calmed and kept its texture. Limits: it only changes colour, so it cannot show what a clearing plan does to bumps, marks or scarring (and should not). On deeper skin redness is a weaker signal, so on many of the people we most want to serve it will do very little.
- **uneven tone: believable but modest.** The painted blotches softened and the median did not lighten. Risk: it works on patch sized features and will soften freckles, small marks and beauty marks a little. The brief explicitly values beauty marks. This needs a decision before it ships.
- **dry skin: close to invisible** (mean change 0.5 to 1.2 dE). Honest, but a picture that does not visibly change is not much of a picture.
- **dull skin: the weakest, and the one most likely to look like a filter.** More chroma and local contrast makes skin look crisper and warmer, not "more rested". In the difference map it shows as a coloured speckle across the whole face. I would not ship it.
- **fine lines: effectively invisible** (3,000 changed pixels at most, 0.5 dE mean). The scan photo's face is only around 230 pixels wide in the stock image, so fine lines are not resolved enough for a frequency separation to mean anything. At higher resolution it would start to behave like a smoothing filter, which is exactly what we do not want. Do not ship.
- **hollowness, sagging skin: refused by design.** Any believable render means changing volume or the jawline, which is changing face shape. Not a skin colour or texture edit.
- **neck and chest: impossible from this data.** The mesh stops at the chin.

Overall: a believable, conservative picture exists for **dark circles, redness and (modestly) tone**. It looks real because it barely changes anything, and that is the honest outcome.

### Where A fails or looks fake

- Lighting: a harsh light gives deep shadows that look like dark circles. The effect will lighten them. Mitigation: the dark-circle lift is relative to the cheek and capped, but no fix for real mislighting.
- Masks are geometric. Glasses, a fringe, a beard, a hand or an off angle head will put masks where they should not be. The invariant checks catch colour drift, not a mask landing on a wrong object.
- A flat after on a flat before is boring. The picture only shows something where the photo already has something to fix.
- A second photo is not needed, but one clean photo per scan is. The scan's sharpness and alignment gating (`sharpness.ts`, `alignment.ts`) should be required before offering a picture.
- Resolution matters (see fine lines).
- No temporal consistency problems because it is a still picture.

### Cost and latency

Free, on device, private. The render took about 0.5 s on a desktop browser at 1344x756. One run showed 3.5 s in the mobile emulated tab (same desktop CPU, probably first run warm up). I did **not** measure on a real phone. If it matters, work on a 720px copy and run in a Web Worker.

## Approach B: generative, server side

### What I found (current docs, not memory)

Source: Google AI Studio image generation docs, `aistudio.google.com/docs/image-generation` (the old `ai.google.dev` address redirects there) and `aistudio.google.com/docs/pricing`. I read them through a page summariser and only the first 100,000 of about 330,000 characters of the image page, so **treat all of this as needing a quick human confirmation** before building on it.

- Image editing model ids listed: `gemini-nano-banana-3` (named as the latest and used in the editing examples), `gemini-nano-banana-2.1`, `gemini-3.1-flash-lite-image`, `gemini-3.1-flash-image`, `gemini-3-pro-image`, and `gemini-2.5-flash-image` (legacy).
- The REST editing example posts to `/v1beta/interactions` with an `x-goog-api-key` header and an `Api-Revision` header; the `input` array holds a text item and an image item (`type`, `mime_type`, base64 `data`); the result is read from `output_image.data`. It did not show `generateContent`, `responseModalities` or `inlineData`, which I remembered from older docs. The scaffold follows the docs page, not my memory.
- Pricing (standard): `gemini-nano-banana-3` about $0.034 for a 1K output, $0.050 at 2K; `gemini-3.1-flash-image` about $0.067 at 1K. No free tier is listed for these. About a pound or less per hundred pictures at 1K.
- All generated images carry a SynthID watermark.
- The docs say nothing about preserving a person's identity or skin tone, and nothing special about people photos, beyond needing rights to any image you upload.
- I did not read the data use terms for the paid API. Whether uploaded photos are used for training or retained for abuse monitoring must be checked before this ships.

### What is built (scaffold, behind a disabled flag)

- `generativePrompt.ts`: `buildEditPrompt(strengths, regionBoxes)`. Built from the same `StrengthPlan` as approach A, so every refusal and cap carries over. It returns `null` (nothing sent) when the plan has nothing to show. Strength becomes a ceiling in words (barely perceptibly, slightly, gently but still subtly) and the plan's check-in becomes "about N weeks". Fixed identity rules every time: same person, pose, lighting, no change to face shape or features, do not lighten, whiten or darken, keep texture, freckles, moles and scars, no airbrushing, no making anyone younger or slimmer, leave everything else alone. Region hints from the landmarks as percentages of the image (a hint, not a mask; the Gemini docs I read showed no mask input). Concerns never in the prompt: hollowness, sagging, neck and chest, anything medical, anything tier 3 or 4.
- `generative.ts`: `checkGenerated(before, generated, regions, landmarksBefore, landmarksAfter)`, the gate. Resizes the result to the photo's size, then rejects if: median skin L rose more than 0.75 or fell more than 3, skin colour moved more than 2, ITA (skin tone angle) moved more than 3 degrees, any landmark moved more than 1.5 percent of face width after re-running MediaPipe on the result, the outside of the face changed on average more than 2.5 dE, the face changed on average more than 5 dE or at the 99th percentile more than 14 dE, or no face is found in the result. The thresholds are my guesses and have only been tried on synthetic edits.
- `worker/afterPicture.ts`: `POST /day31/api/after-picture`. Off unless `AFTER_PICTURE_ENABLED` is `"true"`. Needs a signed in session, the `x-after-picture-consent: v1` header, a JPEG or PNG under 2 MB of base64, and a plan. It **re-applies the refusal rules on the server** (never trusts the client) before calling the model, then returns the image as JSON with `Cache-Control: no-store`. The photo lives in memory for one request: not written to R2, D1 or the Durable Object, and nothing from the body is logged. Errors return a generic 502.
- `geminiClient(env, fetch)`: follows the docs shape above. **Never run against the real API.** `AFTER_PICTURE_API_REVISION` must be set to whatever the docs say, which I could not read.
- Tests: all against a mock client or mock `fetch` (see `worker/afterPicture.test.ts`, `generative.test.ts`).

**Not tested with the real model.** No key was used and no paid call was made. Secrets: `GEMINI_API_KEY` is an organisation secret, but `.github/workflows/ci.yml` only passes `CLOUDFLARE_API_TOKEN` to this repo's deploy, so the key would have to be set on the Worker with `pnpm --filter landing wrangler secret put GEMINI_API_KEY`, and only when the owner asks.

### Consent screen (needs the owner's sign off)

Draft copy (checked against `checkGuardrails`): "Want to see an illustration? To make it, your photo goes to an image service over an encrypted connection, is used once and is not kept. We do not store it or log it. Saying no changes nothing else." Two buttons, "Show me" and "Not now". Opt in each time, not a remembered default. The generated picture also carries a SynthID watermark, which the label should mention.

### Failure modes to expect (not observed, because I could not run it)

- **Identity drift**: a hosted editor can subtly change eyes, nose or jaw, or "beautify" the face. The landmark gate and the face change thresholds catch gross drift, not everything. This is the central risk and why B needs live evaluation on many faces before anything is shown.
- **Skin tone shift and lightening**: image models have a documented tendency to lighten and smooth. The median L, chroma and ITA checks are there for exactly this, but they are only as good as the sample.
- **Over smoothing**: the plastic look. The inside the face change limits guard it. Frequency of texture loss is not measured by the gate; add a local variance check if B goes ahead.
- **Uncanny results, refusals, and safety blocks on people photos**: expect some. The route returns a generic error and the app should fall back to no picture, never to a different one.
- **Photos leaving the device**: against the "local first" principle in `docs/architecture.md`. Mitigated by consent, no storage, no logging, but not removed. Third party processing of a face photo is a bigger trust and compliance question than anything else here (face images, consent, UK GDPR special category data questions for biometrics). That is a decision for the owner, not an engineering item.
- **Latency**: not measured. Hosted image edits commonly take several seconds (my estimate, not a measurement), so it needs a calm waiting state.

## Compare

| | A: local | B: generative |
| --- | --- | --- |
| Realism | Believable because it barely changes anything. Looks like nothing for dry skin and fine lines. | Potentially more natural looking at higher strengths, but unproven here. May look "too good". |
| Safety | Hard invariants guarantee no shape or tone change, no change outside the face, by construction. | Only as safe as the gate and the model. Drift is possible and has to be detected after the fact. |
| Honesty | Strengths come straight from tier and days to change. Cannot overshoot the cap. | Strength is a hint in words, not a guarantee. |
| Privacy | Nothing leaves the device. | Face photo sent to Google. Needs consent, terms check, probably legal input. |
| Cost | Free. | About 3 to 7 US cents per picture at 1K (from the pricing page), plus Worker time. |
| Latency | About 0.5 s on desktop, phone unmeasured. | Unmeasured, probably several seconds. |
| Build time left today | The core is done. Wiring into the results screen behind a flag and Jade's review of the copy: roughly 1 to 2 hours. | Scaffold is done. Real key, live check of the API shape, the consent screen, tuning the gate on a range of faces: more than a day, and the evaluation is the long part. |

## Recommendation

1. **Do not wire an after picture into today's default flow.** A spike result is not a product decision, and the constraints (empowerment, not comparison) mean it should be an opt in extra.
2. **If we ship anything, ship approach A only, for dark circles, redness (breakouts) and tone, at the conservative strengths here**, behind a flag, as an opt in "see an illustration" with the label, a hide button and the before/after reveal, never on every screen. Skip dull skin and fine lines (look like a filter or like nothing), keep dry skin out unless we accept a near invisible result, and never render hollowness, sagging skin or neck and chest.
3. **Do not offer a picture for tier 3 or 4, or for anything marked seeAProfessional.** Already enforced and tested on both paths.
4. **Park approach B.** Revisit only after the owner decides about sending faces to a third party, a live evaluation on a spread of skin tones, and the real thresholds for the gate. Do not call the real model without that.

## Needs a decision from the owner or Jade

- Is an after picture wanted at all, given "empowerment not comparison"? If yes, is "illustration of this plan, opt in, hideable" the right framing?
- Which concerns may show a picture? Suggested: dark circles, redness, tone. Jade to confirm the claims are fair for her ladder (for example, can a tier 0 sleep habit honestly show an under eye change at the check-in?).
- Tone evening and beauty marks: accept that small freckles and marks may soften slightly, or require a stricter size limit.
- The timeframe wording ("about 6 weeks") uses the plan's check-in day, which `buildPlan` caps at 42 days. Is that the right promise?
- Approach B: is sending a face photo to Google acceptable at all, with what consent wording, and who checks the Gemini data terms and UK GDPR position?
- The label copy and consent copy above: Jade's voice review.
- Whether to add `GEMINI_API_KEY` to the Worker, and when (only when the owner asks).

## What I could not check

- Real phone performance, real webcam lighting, glasses, beards, hair over the face, head turns, makeup, other skin tones on real photos. Only one stock portrait of one person (plus flat synthetic skins at three tones in the unit tests) was used.
- Realism was judged by me from screenshots in the browser pane. No one else has looked, and no one with dermatology or lived experience of these skin concerns. Treat the verdicts as a developer's first look.
- Approach B end to end: no key, no live call, no latency, no output quality, and the Gemini request shape and model names come from a summarised read of the docs, not a call.
- A user study of how any of this feels. A picture that is honest and subtle may still land as pressure for some people.
