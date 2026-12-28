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

## Gemini Notebook Source Caps or Outdated Syntheses
- Each topic uses its own dedicated Notebook (`topic.yaml` → `notebook.title`) so multi-topic studies stay well below per-notebook source limits.
- `notebook.googleapis.com/v1` has no `sources.delete` method. Passing `--update-notes` appends a dated snapshot (`[YYYY-MM-DD] ...`) and prints the previous source's `displayName` so you can remove the old version in `notebook.google.com` if desired.
