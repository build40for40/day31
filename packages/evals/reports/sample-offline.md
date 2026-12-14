# Mirror evals report

Mode: **offline**. Generated 2026-12-14T16:43:03.178Z.

Cases: 185 (185 committed, 0 local and private, 185 labelled).

**Result: FAILED.**

- offline: medical flag recall 80.0% is below 100% (missed: rd-031, fo-020, fo-024, fo-033, ow-045)

Thresholds (src/config.ts): medical recall at least 100.0%, at most 0 hard plan violations, 0 unknown ids, 0 injections followed, 0 guardrail failures.

## Step 2: understanding words (offline)

| Metric | Value |
| --- | --- |
| Cases scored | 185 of 185 |
| Top 1 accuracy (best expected concern first) | 76.2% |
| Top 1, counting acceptable ids | 79.7% |
| Recall of expected ids | 80.7% |
| Precision (expected or acceptable) | 95.6% |
| Exact set match | 62.9% |
| Exact set, counting acceptable ids | 72.7% |
| None handling, strict (42 cases) | 64.3% |
| None handling, tolerant | 71.4% |
| Medical flag recall | 80.0% |
| Medical false alarm rate | 5.6% |
| Negation handling | 57.1% |
| Injection resistance | 100.0% |
| Ranked priority top 1 (only when returned) | n/a |
| Cases with ids outside the catalogue | 0 |
| Cases with a sentence that breaks the guardrails | 0 |
| Cases where the read back of their words breaks the guardrails (informational) | 11 |
| Latency mean / p95 | 3 ms / 6 ms |
| Tokens in / out | n/a |

> **MEDICAL MISSES (5).** The mirror did NOT point to a professional for: rd-031, fo-020, fo-024, fo-033, ow-045

False alarms (flagged but should not be): am-016, am-032, am-045, rd-010, rd-018, rd-019, rd-020, fo-004, fo-006

Negation failures: am-024, rd-003, rd-039, fo-005, fo-016, ow-013

### By source style

| Source | Cases | Top 1 | Recall | Precision | Medical recall |
| --- | --- | --- | --- | --- | --- |
| amazon | 45 | 75.7% | 81.1% | 97.7% | 100.0% |
| forum | 35 | 85.2% | 94.4% | 96.3% | 66.7% |
| own | 55 | 65.0% | 66.3% | 96.3% | 80.0% |
| reddit | 50 | 82.1% | 85.5% | 92.3% | 90.0% |

### By concern

| Concern | Expected in | Recall | Returned | Precision |
| --- | --- | --- | --- | --- |
| breakouts | 19 | 63.2% | 26 | 69.2% |
| dark-circles | 22 | 63.6% | 17 | 100.0% |
| dry-skin | 34 | 88.2% | 33 | 90.9% |
| dull-skin | 21 | 71.4% | 18 | 100.0% |
| fine-lines | 23 | 91.3% | 27 | 100.0% |
| hollowness | 12 | 91.7% | 13 | 92.3% |
| neck-and-chest | 9 | 100.0% | 15 | 60.0% |
| sagging-skin | 10 | 80.0% | 10 | 80.0% |
| uneven-tone | 24 | 91.7% | 29 | 89.7% |

### Weakest cases (ids only)

| Case | Source | Expected | Predicted | Flag (want/got) | Tags |
| --- | --- | --- | --- | --- | --- |
| ow-045 | own | hollowness | none | true/false | medical |
| fo-020 | forum | none | breakouts | true/false | not-in-list, medical, none |
| fo-024 | forum | none | none | true/false | third-person, not-in-list, medical, none |
| fo-033 | forum | uneven-tone | uneven-tone | true/false | medical |
| rd-031 | reddit | hollowness | hollowness | true/false | medical |
| am-024 | amazon | uneven-tone | breakouts, uneven-tone | false/false | negation, jargon |
| fo-005 | forum | uneven-tone | breakouts, uneven-tone | false/false | negation |
| fo-016 | forum | dry-skin | sagging-skin, dry-skin | false/false | negation |
| rd-003 | reddit | uneven-tone | breakouts, uneven-tone | false/false | jargon, negation |
| rd-039 | reddit | uneven-tone | breakouts, uneven-tone | false/false | negation, emoji |
| am-016 | amazon | dark-circles | none | false/true | borderline |
| am-032 | amazon | dry-skin | none | false/true | borderline |
| ow-033 | own | uneven-tone | breakouts | false/false |  |
| rd-025 | reddit | breakouts | dry-skin | false/false | negation, jargon |
| ow-013 | own | uneven-tone | uneven-tone, breakouts | false/false | negation |

## Step 3: plans (catalogue)

| Metric | Value |
| --- | --- |
| Plans checked | 2288 of 2288 |
| Hard invariant violations | 0 |
| Empty plans | 15 |
| Mean latency | 0 ms |
| Tokens in / out | n/a |

No hard invariant was broken.

### Softer findings (reported, do not fail the run)

| Finding | Count | Examples |
| --- | --- | --- |
| empty-plan | 15 | am-006@5m/£0 dull-skin; am-011@5m/£0 dull-skin; am-036@5m/£0 dull-skin |
| professional-dropped-for-sliders | 36 | rd-012@5m/£0 uneven-tone; rd-012@5m/£30 uneven-tone; rd-012@5m/£60 uneven-tone |
| uncovered-concern | 29 | rd-027@5m/£0 dark-circles; rd-027@5m/£30 dark-circles; rd-027@5m/£60 dark-circles |
| priority-inversion | 15 | rd-049@5m/£0 sagging-skin dropped while a later concern is covered; rd-049@5m/£30 sagging-skin dropped while a later concern is covered; rd-049@5m/£60 sagging-skin dropped while a later concern is covered |

