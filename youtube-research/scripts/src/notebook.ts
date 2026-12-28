import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { NOTEBOOK_RELOGIN_COMMAND, NotebookAuthError, resolveGcpProject } from "./credentials";
import { getWorkspacePaths } from "./paths";
import { loadApprovedShortlist, loadTopicConfig } from "./topic";
import type { NotebookSyncState } from "./types";

export const NOTEBOOK_API_BASE = "https://notebook.googleapis.com/v1";

export interface NotebookSyncOptions {
  projectId?: string;
  updateNotes?: boolean;
  dryRun?: boolean;
  fetchFn?: typeof fetch;
  onProgress?: (message: string) => void;
}

export interface NotebookSyncReport {
  topic: string;
  notebookName: string;
  displayName: string;
  dryRun: boolean;
  addedUrls: number;
  skippedUrls: number;
  addedNotes: number;
  skippedNotes: number;
  statusCounts: Record<string, number>;
  changedNotesSkipped: string[];
  warnings: string[];
  failedSources: Array<{ key: string; error: string }>;
}

interface RemoteSource {
  name?: string;
  displayName?: string;
  state?: string;
  originalUrl?: string;
  webContent?: { url?: string };
  error?: { message?: string };
}

export function sha256Hex(content: string): string {
  const hasher = new Bun.CryptoHasher("sha256");
  hasher.update(content);
  return hasher.digest("hex");
}

async function notebookRequest<T>(
  path: string,
  accessToken: string,
  projectId: string,
  init: { method?: string; body?: unknown },
  fetchFn: typeof fetch,
): Promise<T> {
  const url = `${NOTEBOOK_API_BASE}${path}`;
  const headers: Record<string, string> = {
    Authorization: `Bearer ${accessToken}`,
    "x-goog-user-project": projectId,
  };
  const reqInit: RequestInit = {
    method: init.method ?? "GET",
    headers,
  };
  if (init.body !== undefined) {
    headers["Content-Type"] = "application/json";
    reqInit.body = JSON.stringify(init.body);
  }

  const res = await fetchFn(url, reqInit);
  if (res.status === 401 || res.status === 403) {
    const body = (await res.text().catch(() => "")).slice(0, 400);
    throw new NotebookAuthError(
      `Gemini Notebook API auth failed (HTTP ${res.status}: ${body}). Re-authenticate with:\n  ${NOTEBOOK_RELOGIN_COMMAND}`,
    );
  }
  if (!res.ok) {
    const body = (await res.text().catch(() => "")).slice(0, 400);
    throw new Error(`Gemini Notebook API ${init.method ?? "GET"} ${path} failed (HTTP ${res.status}): ${body}`);
  }
  return (await res.json()) as T;
}

function loadSyncState(syncPath: string): NotebookSyncState | null {
  if (!existsSync(syncPath)) return null;
  return JSON.parse(readFileSync(syncPath, "utf8")) as NotebookSyncState;
}

function saveSyncState(syncPath: string, state: NotebookSyncState): void {
  mkdirSync(dirname(syncPath), { recursive: true });
  writeFileSync(syncPath, `${JSON.stringify(state, null, 2)}\n`, "utf8");
}

function collectSynthesisFiles(
  rootDir: string,
  topic: string,
): Array<{ relKey: string; absPath: string; label: string }> {
  const paths = getWorkspacePaths(rootDir, topic);
  const found: Array<{ relKey: string; absPath: string; label: string }> = [];

  if (existsSync(paths.criadoresDir)) {
    const entries = readdirSync(paths.criadoresDir)
      .filter((name) => name.endsWith(".md"))
      .sort();
    for (const file of entries) {
      const slug = file.replace(/\.md$/, "");
      found.push({
        relKey: `criadores/${file}`,
        absPath: join(paths.criadoresDir, file),
        label: `Criador — ${slug}`,
      });
    }
  }

  if (existsSync(paths.comparativoPath)) {
    found.push({
      relKey: "comparativo.md",
      absPath: paths.comparativoPath,
      label: `Comparativo — ${topic}`,
    });
  }

  return found;
}

export async function syncNotebook(
  rootDir: string,
  topic: string,
  accessToken: string,
  options: NotebookSyncOptions = {},
): Promise<NotebookSyncReport> {
  const config = await loadTopicConfig(rootDir, topic);
  const shortlist = await loadApprovedShortlist(rootDir, topic);
  const paths = getWorkspacePaths(rootDir, topic);

  const fetchFn = options.fetchFn ?? fetch;
  const dryRun = Boolean(options.dryRun);
  const projectId = dryRun ? (options.projectId ?? config.gcpProject ?? "") : resolveGcpProject(options.projectId, config.gcpProject);

  let state = loadSyncState(paths.notebookSyncPath);

  if (!state) {
    if (dryRun) {
      return {
        topic,
        notebookName: "(would create)",
        displayName: config.notebook.title,
        dryRun: true,
        addedUrls: shortlist.videos.length,
        skippedUrls: 0,
        addedNotes: collectSynthesisFiles(rootDir, topic).length,
        skippedNotes: 0,
        statusCounts: {},
        changedNotesSkipped: [],
        warnings: [],
        failedSources: [],
      };
    }

    options.onProgress?.(`Creating dedicated Gemini Notebook "${config.notebook.title}"...`);
    const created = await notebookRequest<{ name: string; displayName?: string }>(
      "/notebooks",
      accessToken,
      projectId,
      { method: "POST", body: { display_name: config.notebook.title } },
      fetchFn,
    );
    const nowIso = new Date().toISOString();
    state = {
      topic,
      notebookName: created.name,
      displayName: created.displayName ?? config.notebook.title,
      createdAt: nowIso,
      updatedAt: nowIso,
      sources: [],
    };
    saveSyncState(paths.notebookSyncPath, state);
  }

  const remoteUrls = new Set<string>();
  if (!dryRun) {
    let pageToken: string | undefined;
    do {
      const query = pageToken ? `?pageToken=${encodeURIComponent(pageToken)}` : "";
      const remote = await notebookRequest<{ sources?: RemoteSource[]; nextPageToken?: string }>(
        `/${state.notebookName}/sources${query}`,
        accessToken,
        projectId,
        { method: "GET" },
        fetchFn,
      );
      for (const s of remote.sources ?? []) {
        const resolvedUrl = s.originalUrl ?? s.webContent?.url;
        if (resolvedUrl) remoteUrls.add(resolvedUrl);
      }
      pageToken = remote.nextPageToken;
    } while (pageToken);
  }

  const report: NotebookSyncReport = {
    topic,
    notebookName: state.notebookName,
    displayName: state.displayName,
    dryRun,
    addedUrls: 0,
    skippedUrls: 0,
    addedNotes: 0,
    skippedNotes: 0,
    statusCounts: {},
    changedNotesSkipped: [],
    warnings: [],
    failedSources: [],
  };

  const bumpStatus = (st: string) => {
    report.statusCounts[st] = (report.statusCounts[st] ?? 0) + 1;
  };

  // 1) Sync approved YouTube URLs
  for (const video of shortlist.videos) {
    const alreadyTracked = state.sources.some((s) => s.type === "youtube" && s.key === video.url);
    if (alreadyTracked || remoteUrls.has(video.url)) {
      report.skippedUrls += 1;
      continue;
    }

    if (dryRun) {
      report.addedUrls += 1;
      continue;
    }

    const displayName = `[${video.publishedAt.slice(0, 10)}] ${video.creator} — ${video.title}`.slice(0, 120);
    try {
      options.onProgress?.(`Adding YouTube URL: ${displayName}`);
      const created = await notebookRequest<RemoteSource>(
        `/${state.notebookName}/sources`,
        accessToken,
        projectId,
        {
          method: "POST",
          body: {
            display_name: displayName,
            web_content: { url: video.url },
          },
        },
        fetchFn,
      );
      const sourceState = created.state ?? "PROCESSING";
      bumpStatus(sourceState);
      if (sourceState === "FAILED") {
        report.failedSources.push({
          key: video.url,
          error: created.error?.message ?? "Notebook source returned state=FAILED",
        });
        continue;
      }

      state.sources.push({
        sourceName: created.name ?? "",
        displayName,
        type: "youtube",
        key: video.url,
        syncedAt: new Date().toISOString(),
        state: sourceState,
      });
      state.updatedAt = new Date().toISOString();
      saveSyncState(paths.notebookSyncPath, state);
      report.addedUrls += 1;
    } catch (err) {
      if (err instanceof NotebookAuthError) throw err;
      report.failedSources.push({
        key: video.url,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  // 2) Sync local Markdown synthesis documents (append-only, SHA-256 tracked)
  const noteFiles = collectSynthesisFiles(rootDir, topic);
  const dateStamp = new Date().toISOString().slice(0, 10);

  for (const note of noteFiles) {
    const content = readFileSync(note.absPath, "utf8");
    const hash = sha256Hex(content);
    const priorRecords = state.sources.filter((s) => s.type === "note" && s.key === note.relKey);
    const latest = priorRecords[priorRecords.length - 1];

    if (latest && latest.sha256 === hash) {
      report.skippedNotes += 1;
      continue;
    }

    if (latest && !options.updateNotes) {
      report.changedNotesSkipped.push(note.relKey);
      report.warnings.push(
        `Synthesis "${note.relKey}" changed since last sync. Re-run with --update-notes to upload a dated snapshot (Notebook API v1 is append-only).`,
      );
      continue;
    }

    if (dryRun) {
      report.addedNotes += 1;
      continue;
    }

    const displayName = latest ? `[${dateStamp}] ${note.label}` : note.label;
    try {
      options.onProgress?.(`Uploading synthesis Markdown: ${displayName}`);
      const created = await notebookRequest<RemoteSource>(
        `/${state.notebookName}/sources`,
        accessToken,
        projectId,
        {
          method: "POST",
          body: {
            display_name: displayName,
            mime_type: "text/markdown",
            text_content: { content },
          },
        },
        fetchFn,
      );
      const sourceState = created.state ?? "ACTIVE";
      bumpStatus(sourceState);
      if (sourceState === "FAILED") {
        report.failedSources.push({
          key: note.relKey,
          error: created.error?.message ?? "Notebook source returned state=FAILED",
        });
        continue;
      }

      state.sources.push({
        sourceName: created.name ?? "",
        displayName,
        type: "note",
        key: note.relKey,
        sha256: hash,
        syncedAt: new Date().toISOString(),
        state: sourceState,
      });
      state.updatedAt = new Date().toISOString();
      saveSyncState(paths.notebookSyncPath, state);
      report.addedNotes += 1;

      if (latest) {
        report.warnings.push(
          `Uploaded new dated snapshot "${displayName}" for "${note.relKey}". Because Notebook API v1 has no delete endpoint, optionally remove "${latest.displayName}" in notebook.google.com.`,
        );
      }
    } catch (err) {
      if (err instanceof NotebookAuthError) throw err;
      report.failedSources.push({
        key: note.relKey,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return report;
}
