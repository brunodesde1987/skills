# Setup & Troubleshooting (`yt-research`)

## Credentials Setup

`yt-research` reads keys from environment variables first, falling back to macOS
Keychain (account defaults to `$USER`, override with `YT_RESEARCH_KEYCHAIN_ACCOUNT`):

- **YouTube Data API v3:** `YOUTUBE_API_KEY` env var or Keychain service `youtube-api-key` (restrict the key strictly to `youtube.googleapis.com`).
- **Gemini API:** `GEMINI_API_KEY` env var or Keychain service `gemini-api-key`.
- **Gemini Notebook API (optional):** OAuth ADC with scope `https://www.googleapis.com/auth/notebook` via a Desktop OAuth client (flagged as AI-powered agent) saved to `$HOME/.config/gcloud/notebook-client-secret.json` (override path with `YT_RESEARCH_OAUTH_CLIENT`).
- **GCP Project ID:** Set `gcpProject` in `topics/<topic>/topic.yaml`, pass `--project <GCP_PROJECT_ID>`, or export `YT_RESEARCH_GCP_PROJECT`.

## Gemini Notebook OAuth Expired (`401` / `invalid_grant`)
Personal OAuth apps in Google Cloud *Testing* mode expire refresh tokens roughly every 7 days. Re-authenticate cleanly:
```bash
gcloud auth application-default login \
  --client-id-file="$HOME/.config/gcloud/notebook-client-secret.json" \
  --scopes="https://www.googleapis.com/auth/cloud-platform,https://www.googleapis.com/auth/notebook"
gcloud auth application-default set-quota-project "<GCP_PROJECT_ID>"
```

## YouTube Data API Quota Exceeded (`403 quotaExceeded`)
Stop immediately and wait for midnight Pacific Time (PT) reset. Never create a second GCP project or swap API keys to evade quota limits (YouTube Developer Policies §III.D.1).

## Approved Video Disappeared or Turned Private
- During `analyze`: `yt-research` logs the `400`/`403` error and continues with remaining videos without touching prior transcripts. Report the skipped video to the user.
- During `cache refresh`: `yt-research` checks `shortlist-approved.yaml` against live YouTube `videos.list` status and prints any approved `videoId`s no longer public so you can decide whether to remove their local transcripts and notes.

## 30-Day Cache Expiration Warning
YouTube API raw metadata in `.cache/<topic>/` must not be kept past 30 days:
```bash
yt-research cache status <topic>
yt-research cache prune <topic>     # removes expired .cache/ files; leaves topics/ untouched
yt-research cache refresh <topic>   # re-fetches live YouTube API snapshot and checks approved videos
```

## Gemini Notebook Source Caps, Rate Limits, or Outdated Syntheses
- Each topic uses its own dedicated Notebook (`topic.yaml` → `notebook.title`) so multi-topic studies stay well below per-notebook source limits.
- **Per-minute rate limit (`HTTP 429 RESOURCE_EXHAUSTED`):** `POST /notebooks/{id}/sources` enforces roughly ~20 source creations per minute. When syncing >20 URLs, the first ~20 succeed and are recorded in `topics/<topic>/notebook-sync.json`. Wait ~60 seconds and re-run `yt-research notebook sync <topic>` — it skips already-synced URLs and finishes the remainder cleanly.
- `notebook.googleapis.com/v1` has no `sources.delete` method. Passing `--update-notes` appends a dated snapshot (`[YYYY-MM-DD] ...`) and prints the previous source's `displayName` so you can remove the old version in `notebook.google.com` if desired.

## Gemini API `finishReason="RECITATION"` on Verbatim Transcription
Popular/indexed YouTube videos occasionally trigger Gemini's anti-recitation filter when asked for a full word-for-word transcription (`--only-transcripts`). Do **not** try to work around the filter to force verbatim copying. Instead, use `--direct-notes`:
```bash
yt-research analyze <topic> --direct-notes --dry-run
yt-research analyze <topic> --direct-notes --max-cost <APPROVED_USD>
```
Without `--video`, `--direct-notes` automatically skips videos that already have a local transcript (or notes) and generates original paraphrased `notas.md` + `decisoes.md` (with `[MM:SS]` timestamps and `[tela: ...]` visual metrics) directly from the public YouTube URLs.

## Gemini API `HTTP 429` (Monthly Spending Cap / Burst Throttle)
If a long batch encounters `Your project is temporarily rate-limited to prevent exceeding its monthly spending cap`, the CLI isolates the error and continues remaining videos. Retry the failed video with `--video <ID>`, and check the project's monthly spend cap in Google AI Studio / Cloud Billing before launching larger batches.

## Model Selection Notes (Why Multimodal Flash over Audio-Only / Notebook-Only)
- **Why not Gemini Notebook alone:** `notebook.googleapis.com/v1` is append-only (`create`/`get`/`list` sources); it exposes neither transcript export nor chat endpoints, and ingests captions rather than visual slides/tables.
- **Why not `gemini-transcribe-1`:** Dedicated ASR models require uploaded audio files (which would require downloading YouTube audio, violating YouTube ToS), are audio-only (missing tables, slides, and simulators), and cost more per token than multimodal `gemini-3.8-flash` (`fps=0.2`, `thinkingLevel: "low"`).
