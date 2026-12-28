# Stage 5 — Composed Domain Skill & Final Review (Passes 4–5)

## Pass 4 — Generate or Update Repo-Local Composed Skill

Write domain skills **repo-locally** at `<repo-root>/.agents/skills/<domain>/` so Antigravity discovers them automatically inside that workspace without polluting global `~/.agents/skills/`. *(Never write to `~/.agents/skills/` without explicit user confirmation.)*

Use **progressive disclosure** — one lean router skill + focused on-demand reference modules:

```text
<repo-root>/.agents/skills/<domain>/
├── SKILL.md                    # User's philosophy, mandatory live-context gate & router
└── references/
    ├── <context-module>.md     # Optional shared live-context checklist (e.g. cenario-macro.md for finance)
    └── <topic>/
        ├── filosofia.md        # User's chosen principles, consensus rules & decision checklist
        └── <subtopic>.md       # Focused modules loaded only when relevant
```

### Guardrails when authoring domain skills
- **Paraphrased principles only:** Never copy verbatim transcript passages into any skill file.
- **Verify numbers before baking them in:** Check any formula, limit, or threshold against the underlying transcript (`topics/<topic>/transcripts/`) and, for legal/tax figures, against current official sources.
- **Two-layer separation (required when `topic.yaml` defines `regulatoryContext` or finance/macro sensitivity):**
  - `SKILL.md` MUST enforce a mandatory **Step 1 (Current Context Check)** before applying **Step 2 (Timeless Fundamentals & User Philosophy)** for actionable evaluations (skipping live lookup for purely conceptual questions), with a clear offline fallback when web search is unavailable.
  - Keep dated/mutable market facts (bank lists, spreads, illustrative tickers, active product parameters) isolated in a single dated snapshot module (e.g., `references/snapshot-mercado.md`), keeping timeless modules free of dated figures and brand endorsements.
  - For Brazilian personal finance (`investimentos`), include `references/cenario-macro.md` covering live Brazil & global indicators (Selic & Copom/Focus trend, IPCA, real Tesouro yields, fiscal risk, US Fed rates, FX/global sentiment) + active tax/CMN rules check.
- **Self-contained & `agentskills.io` best practices:** Keep `SKILL.md` ≤ 500 lines with an imperative, user-intent `description` (≤ 1,024 chars, including everyday triggers and explicit out-of-scope negatives); never use relative links that escape outside the skill folder (`../../../../`); bundle deterministic executable scripts in `scripts/` for error-prone math (e.g., compounded tax/equivalence calculations) instead of relying on mental arithmetic; and use plain-text formulas (not LaTeX `$$...$$`) for terminal readability.
- **Incremental waves:** When a new topic (e.g., `fiis`, `etfs`) or wave is added to an existing `<domain>` skill, update `SKILL.md`'s router and add/revise only the affected `references/<topic>/` files rather than rewriting unrelated modules.

## Pass 5 — Mandatory Final Skill Review (Claude Fable 5.2, Effort Medium)

Before declaring any generated or updated skill complete:

1. **Ask permission** if running `claude -p` incurs paid API/plan usage, or proceed if the user already explicitly requested Claude Fable 5.2 review for the session.
2. Run the review with `--disable-slash-commands` and explicit non-recursion instructions so it cannot trigger `youtube-research` recursively:
   ```bash
   claude -p --model claude-fable-5-2 --effort medium --no-session-persistence \
     --disable-slash-commands --add-dir "<repo-root>/.agents/skills/<domain>" -- \
     "Do not run yt-research or execute any workflow stage. Read and review all files under <repo-root>/.agents/skills/<domain>/ as an expert agent-skill designer. Check trigger clarity, progressive disclosure, decision actionability, separation of timeless rules from live context/regulations, absence of verbatim transcript text, and edge cases. Return prioritized concrete edits."
   ```
3. Apply valid fixes.
4. Validate YAML frontmatter parses cleanly with Bun:
   ```bash
   bun -e 'const s = await Bun.file("<repo-root>/.agents/skills/<domain>/SKILL.md").text(); const m = s.match(/^---\n([\s\S]*?)\n---/); if (!m) throw new Error("Missing frontmatter"); const fm = Bun.YAML.parse(m[1]); if (!fm.name || !fm.description) throw new Error("Missing name/description"); console.log("OK:", fm.name);'
   ```
