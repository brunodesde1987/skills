# Stage 5 — Multi-Pass Synthesis & Decision Coaching (Passes 1–3)

Write outputs in the language configured in `topics/<topic>/topic.yaml` (`language`, e.g., `pt-BR`). Keep raw transcript text out of synthesis context whenever `decisoes.md` and `notas.md` suffice.

## Pass 1 — Per-Creator Profiles (`topics/<topic>/criadores/<creator>.md`)

Process **one creator at a time** (or in parallel using fresh general-purpose subagents with write access, one per creator):

- **Subagent contract:** Input is a single creator directory (`topics/<topic>/videos/<creator>/`). The subagent writes `topics/<topic>/criadores/<creator>.md` directly and returns **only the file path + a ≤5-line summary** — never transcript text.
- **Large creator split:** If a creator's `decisoes.md` files exceed ~30k tokens, process them in subtopic batches before merging.
- **Length cap:** Keep each `criadores/<creator>.md` under **~1,500 words**.
- **Required sections:**
  1. Core timeless philosophy & repeatable decision rules (citing `videoId` + `[MM:SS]`).
  2. Practical metrics, checklists, and thresholds used by the creator.
  3. Evolution across publish dates (explicitly noting if the creator's stance shifted over time).
  4. Disclosed commercial biases / products promoted (courses, research subscriptions, funds) — flagged, never promoted to consensus.
  5. Open verification items (figures or regulatory claims that require checking against current law or the original transcript).

## Pass 2 — Cross-Creator Comparison (`topics/<topic>/comparativo.md`)

Read **only** `topics/<topic>/criadores/*.md` (spot-checking a specific `decisoes.md` or `transcripts/` file only to resolve a concrete contradiction or verify a number).

Build a per-subtopic comparison matrix separating **four distinct categories**:
1. **Timeless consensus:** Principles and structural rules all creators agree on.
2. **True philosophical divergence:** Genuine differences in risk tolerance, simplicity vs. optimization, concentration, active vs. passive posture, etc.
3. **Contextual/era divergence:** Differences driven by conditions at the time each video was recorded (for finance topics: Brazil & global macro regime — Selic/rate cycle, inflation, fiscal outlook, global rates).
4. **Regulatory/rule divergence:** Older videos citing tax, legal, or platform rules that changed since publication — flag with `⚠️ verificar regra vigente` and verify current rules before writing domain skill references.

After `comparativo.md` is saved, run `yt-research notebook sync <topic>` (or `--update-notes` on a second wave) so the dedicated Notebook receives both creator profiles and the comparison.

## Pass 3 — Human Gate 3: Personal Decision Session (`topics/<topic>/decisao.md`)

1. Present the **true philosophical divergences** concisely to the user (grouped by subtopic, showing which creators hold each stance and the real-world tradeoff).
2. Walk the user through choosing their own stance, constraints, and decision heuristics.
3. **Never infer the user's stance.** If the user defers or hasn't answered, stop here and wait — do not proceed to Pass 4.
4. Once confirmed, record the user's explicit choices in `topics/<topic>/decisao.md`.
