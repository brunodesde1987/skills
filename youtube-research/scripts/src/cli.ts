import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { parseArgs } from "node:util";
import { analyzeTopic } from "./analyze";
import { CACHE_TTL_DAYS, getCacheStatus, pruneCache, writeCatalog } from "./cache";
import { getGeminiApiKey, getNotebookAccessToken, getYoutubeApiKey } from "./credentials";
import { DEFAULT_GEMINI_MODEL, DEFAULT_MAX_COST_USD, DEFAULT_VIDEO_FPS } from "./gemini";
import { syncNotebook } from "./notebook";
import { getWorkspacePaths } from "./paths";
import { buildShortlist, formatDurationMMSS, formatShortlistTable } from "./scoring";
import { initTopic, loadApprovedShortlist, loadTopicConfig } from "./topic";
import { discoverTopicVideos, fetchVideoDetails } from "./youtube";

export interface CliDeps {
  cwd: string;
  stdout: (msg: string) => void;
  stderr: (msg: string) => void;
  fetchFn: typeof fetch;
  getYoutubeApiKey: () => string;
  getGeminiApiKey: () => string;
  getNotebookAccessToken: () => string;
}

const HELP_TEXT = `yt-research — Official YouTube Data API v3 + Gemini API + Gemini Notebook CLI

Usage:
  yt-research init <topic> [--title "Notebook Title"]
  yt-research discover <topic> [--max-uploads 350] [--candidates 25]
  yt-research analyze <topic> [--dry-run] [--max-cost 5.00] [--creator SLUG]
                              [--video ID] [--limit N] [--only-transcripts]
                              [--only-notes] [--direct-notes] [--force]
                              [--model ${DEFAULT_GEMINI_MODEL}] [--fps ${DEFAULT_VIDEO_FPS}]
  yt-research notebook sync <topic> [--update-notes] [--dry-run] [--project <GCP_PROJECT_ID>]
  yt-research cache status <topic>
  yt-research cache prune <topic> [--all]
  yt-research cache refresh <topic> [--max-uploads 350] [--candidates 25]
  yt-research --help
`;

function parseNumberFlag(value: string | undefined, name: string): number | undefined {
  if (value === undefined) return undefined;
  const num = Number(value);
  if (Number.isNaN(num) || num < 0) {
    throw new Error(`Invalid numeric value for --${name}: "${value}"`);
  }
  return num;
}

async function runDiscover(
  topic: string,
  restArgs: string[],
  deps: CliDeps,
): Promise<number> {
  const { values } = parseArgs({
    args: restArgs,
    options: {
      "max-uploads": { type: "string" },
      candidates: { type: "string" },
    },
    strict: true,
    allowPositionals: false,
  });

  const config = await loadTopicConfig(deps.cwd, topic);
  const apiKey = deps.getYoutubeApiKey();
  const maxUploadsPerCreator = parseNumberFlag(values["max-uploads"], "max-uploads") ?? 350;
  const candidatesPerCreator =
    parseNumberFlag(values.candidates, "candidates") ?? Math.max(config.targetPerCreator * 2, 20);

  const fetchedAt = new Date().toISOString();
  const videos = await discoverTopicVideos(config, apiKey, {
    maxUploadsPerCreator,
    fetchFn: deps.fetchFn,
  });
  const catalogPath = await writeCatalog(deps.cwd, topic, { topic, fetchedAt, videos });
  const shortlist = buildShortlist(videos, config, candidatesPerCreator, fetchedAt);

  const paths = getWorkspacePaths(deps.cwd, topic);
  mkdirSync(dirname(paths.shortlistPath), { recursive: true });
  writeFileSync(paths.shortlistPath, Bun.YAML.stringify(shortlist, null, 2), "utf8");

  deps.stdout(`Discovered ${videos.length} public video(s) across ${config.creators.length} creator(s).`);
  deps.stdout(`Catalog (30-day ToS cache): ${catalogPath}`);
  deps.stdout(`Shortlist (${shortlist.candidates.length} candidates): ${paths.shortlistPath}\n`);
  deps.stdout(formatShortlistTable(shortlist));
  return 0;
}

export async function runCli(argv: string[], overrides: Partial<CliDeps> = {}): Promise<number> {
  const deps: CliDeps = {
    cwd: overrides.cwd ?? process.cwd(),
    stdout: overrides.stdout ?? ((msg) => console.log(msg)),
    stderr: overrides.stderr ?? ((msg) => console.error(msg)),
    fetchFn: overrides.fetchFn ?? fetch,
    getYoutubeApiKey: overrides.getYoutubeApiKey ?? (() => getYoutubeApiKey()),
    getGeminiApiKey: overrides.getGeminiApiKey ?? (() => getGeminiApiKey()),
    getNotebookAccessToken: overrides.getNotebookAccessToken ?? (() => getNotebookAccessToken()),
  };

  if (argv.length === 0 || argv.includes("--help") || argv.includes("-h")) {
    deps.stdout(HELP_TEXT);
    return 0;
  }

  const [cmd, arg1, arg2, ...rest] = argv;

  try {
    if (cmd === "init") {
      if (!arg1) throw new Error("Missing <topic>. Usage: yt-research init <topic> [--title \"...\"]");
      const { values } = parseArgs({
        args: [arg2, ...rest].filter((x): x is string => x !== undefined),
        options: { title: { type: "string" } },
        strict: true,
        allowPositionals: false,
      });
      const createdPath = await initTopic(deps.cwd, arg1, { title: values.title });
      deps.stdout(`Initialized topic config: ${createdPath}`);
      return 0;
    }

    if (cmd === "discover") {
      if (!arg1) throw new Error("Missing <topic>. Usage: yt-research discover <topic>");
      return await runDiscover(
        arg1,
        [arg2, ...rest].filter((x): x is string => x !== undefined),
        deps,
      );
    }

    if (cmd === "analyze") {
      if (!arg1) throw new Error("Missing <topic>. Usage: yt-research analyze <topic> [--dry-run]");
      const { values } = parseArgs({
        args: [arg2, ...rest].filter((x): x is string => x !== undefined),
        options: {
          "dry-run": { type: "boolean" },
          "max-cost": { type: "string" },
          creator: { type: "string" },
          video: { type: "string" },
          limit: { type: "string" },
          "only-transcripts": { type: "boolean" },
          "only-notes": { type: "boolean" },
          "direct-notes": { type: "boolean" },
          force: { type: "boolean" },
          model: { type: "string" },
          fps: { type: "string" },
        },
        strict: true,
        allowPositionals: false,
      });

      if (values["direct-notes"] && (values["only-transcripts"] || values["only-notes"])) {
        throw new Error("--direct-notes cannot be combined with --only-transcripts or --only-notes.");
      }

      const apiKey = values["dry-run"] ? "" : deps.getGeminiApiKey();
      const report = await analyzeTopic(deps.cwd, arg1, apiKey, {
        dryRun: Boolean(values["dry-run"]),
        maxCostUsd: parseNumberFlag(values["max-cost"], "max-cost") ?? DEFAULT_MAX_COST_USD,
        creator: values.creator,
        videoId: values.video,
        limit: parseNumberFlag(values.limit, "limit"),
        onlyTranscripts: Boolean(values["only-transcripts"]),
        onlyNotes: Boolean(values["only-notes"]),
        directNotes: Boolean(values["direct-notes"]),
        force: Boolean(values.force),
        model: values.model,
        fps: parseNumberFlag(values.fps, "fps"),
        fetchFn: deps.fetchFn,
        onProgress: (m) => deps.stdout(m),
      });

      const hours = (report.estimate.totalDurationSeconds / 3600).toFixed(2);
      if (report.dryRun) {
        deps.stdout(`Dry run for topic "${arg1}" (model: ${report.model}, fps: ${report.fps}):`);
        deps.stdout(`- Pending videos: ${report.estimate.videoCount} (already complete/skipped: ${report.skipped})`);
        deps.stdout(`- Total duration: ${hours}h (${formatDurationMMSS(report.estimate.totalDurationSeconds)})`);
        deps.stdout(
          `- Estimated tokens: ~${report.estimate.estimatedInputTokens.toLocaleString("en-US")} in / ~${report.estimate.estimatedOutputTokens.toLocaleString("en-US")} out`,
        );
        deps.stdout(`- Estimated cost: ~$${report.estimate.estimatedUsd.toFixed(4)} USD`);
        return 0;
      }

      deps.stdout(`\nAnalyze summary for "${arg1}" (${report.model}, fps=${report.fps}):`);
      deps.stdout(`- Transcripts generated: ${report.completedTranscripts}`);
      deps.stdout(`- Notes + decisions generated: ${report.completedNotes}`);
      deps.stdout(`- Skipped (already complete): ${report.skipped}`);
      deps.stdout(
        `- Tokens used: ${report.usage.promptTokens.toLocaleString("en-US")} in / ${report.usage.outputTokens.toLocaleString("en-US")} out (~$${report.actualEstimatedUsd.toFixed(4)} USD)`,
      );
      if (report.haltedByMaxCost) {
        deps.stderr(`Stopped early due to --max-cost guardrail. Re-run with a higher --max-cost to resume.`);
      }
      for (const e of report.errors) {
        deps.stderr(`Error [${e.stage}] ${e.creator}/${e.videoId}: ${e.message}`);
      }
      return report.errors.length > 0 ? 1 : 0;
    }

    if (cmd === "notebook" && arg1 === "sync") {
      if (!arg2) throw new Error("Missing <topic>. Usage: yt-research notebook sync <topic> [--update-notes] [--dry-run]");
      const { values } = parseArgs({
        args: rest,
        options: {
          "update-notes": { type: "boolean" },
          "dry-run": { type: "boolean" },
          project: { type: "string" },
        },
        strict: true,
        allowPositionals: false,
      });

      const token = values["dry-run"] ? "" : deps.getNotebookAccessToken();
      const report = await syncNotebook(deps.cwd, arg2, token, {
        projectId: values.project,
        updateNotes: Boolean(values["update-notes"]),
        dryRun: Boolean(values["dry-run"]),
        fetchFn: deps.fetchFn,
        onProgress: (m) => deps.stdout(m),
      });

      deps.stdout(`Notebook "${report.displayName}" (${report.notebookName})${report.dryRun ? " [DRY RUN]" : ""}:`);
      deps.stdout(`- YouTube URLs: +${report.addedUrls} added, ${report.skippedUrls} skipped`);
      deps.stdout(`- Synthesis notes: +${report.addedNotes} added, ${report.skippedNotes} skipped`);
      const statuses = Object.entries(report.statusCounts)
        .map(([k, v]) => `${k}=${v}`)
        .join(", ");
      if (statuses) deps.stdout(`- Source states: ${statuses}`);
      for (const w of report.warnings) deps.stderr(`Warning: ${w}`);
      for (const f of report.failedSources) deps.stderr(`Failed source (${f.key}): ${f.error}`);
      return report.failedSources.length > 0 ? 1 : 0;
    }

    if (cmd === "cache") {
      if (!arg1 || !arg2) {
        throw new Error("Usage: yt-research cache <status|prune|refresh> <topic> [--all]");
      }
      if (arg1 === "status") {
        await loadTopicConfig(deps.cwd, arg2);
        const status = await getCacheStatus(deps.cwd, arg2);
        if (!status.exists) {
          deps.stdout(`Topic "${arg2}": No cache found yet. Run: yt-research discover ${arg2}`);
          return 0;
        }
        const stateLabel = status.expired
          ? `EXPIRED (> ${CACHE_TTL_DAYS} days — run "yt-research cache prune ${arg2}" or "refresh")`
          : status.warning
            ? `WARNING (approaching ${CACHE_TTL_DAYS}-day YouTube ToS limit)`
            : "OK";
        deps.stdout(
          `Topic "${arg2}" cache: ${stateLabel} | videos=${status.videoCount} | fetchedAt=${status.fetchedAt} | age=${status.ageDays}d`,
        );
        return 0;
      }
      if (arg1 === "prune") {
        const { values } = parseArgs({
          args: rest,
          options: { all: { type: "boolean" } },
          strict: true,
          allowPositionals: false,
        });
        const res = await pruneCache(deps.cwd, arg2, { all: Boolean(values.all) });
        deps.stdout(`Pruned ${res.removed.length} cache file(s); kept ${res.kept.length}. (topics/ untouched)`);
        return 0;
      }
      if (arg1 === "refresh") {
        const code = await runDiscover(arg2, rest, deps);
        const paths = getWorkspacePaths(deps.cwd, arg2);
        if (code === 0 && existsSync(paths.approvedShortlistPath)) {
          const approved = await loadApprovedShortlist(deps.cwd, arg2);
          if (approved.videos.length > 0) {
            const live = await fetchVideoDetails(
              approved.videos.map((v) => v.videoId),
              "check",
              deps.getYoutubeApiKey(),
              deps.fetchFn,
            );
            const liveIds = new Set(live.map((v) => v.videoId));
            const vanished = approved.videos.filter((v) => !liveIds.has(v.videoId));
            if (vanished.length > 0) {
              deps.stderr(
                `\nWarning: ${vanished.length} approved video(s) are no longer public on YouTube (review whether to remove their local transcripts/notes):`,
              );
              for (const v of vanished) {
                deps.stderr(`- ${v.videoId} (${v.creator}): ${v.title}`);
              }
            }
          }
        }
        return code;
      }
    }

    deps.stderr(`Unknown command: ${argv.join(" ")}\n\n${HELP_TEXT}`);
    return 1;
  } catch (err) {
    deps.stderr(`Error: ${err instanceof Error ? err.message : String(err)}`);
    return 1;
  }
}
