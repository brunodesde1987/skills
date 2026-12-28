import { join } from "node:path";

export interface WorkspacePaths {
  rootDir: string;
  topicDir: string;
  topicYamlPath: string;
  approvedShortlistPath: string;
  notebookSyncPath: string;
  transcriptsDir: string;
  videosDir: string;
  criadoresDir: string;
  comparativoPath: string;
  cacheDir: string;
  catalogPath: string;
  shortlistPath: string;
}

function assertSafeSegment(value: string, label: string): string {
  const trimmed = value.trim();
  if (!trimmed || trimmed.includes("/") || trimmed.includes("\\") || trimmed.includes("..")) {
    throw new Error(`Invalid ${label}: "${value}"`);
  }
  return trimmed;
}

export function slugifyTitle(title: string, maxLen = 60): string {
  const normalized = title
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-{2,}/g, "-");

  const bounded = normalized.slice(0, maxLen).replace(/-+$/g, "");
  return bounded || "video";
}

export function formatIsoDatePrefix(publishedAt: string): string {
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(publishedAt.trim());
  if (match?.[1]) {
    return match[1];
  }
  const parsed = new Date(publishedAt);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error(`Invalid publishedAt date: "${publishedAt}"`);
  }
  return parsed.toISOString().slice(0, 10);
}

export function videoStem(publishedAt: string, videoId: string, title: string): string {
  const safeId = assertSafeSegment(videoId, "videoId");
  const datePart = formatIsoDatePrefix(publishedAt);
  const slug = slugifyTitle(title);
  return `${datePart}-${safeId}-${slug}`;
}

export function getWorkspacePaths(rootDir: string, topic: string): WorkspacePaths {
  const safeTopic = assertSafeSegment(topic, "topic");
  const topicDir = join(rootDir, "topics", safeTopic);
  const cacheDir = join(rootDir, ".cache", safeTopic);
  return {
    rootDir,
    topicDir,
    topicYamlPath: join(topicDir, "topic.yaml"),
    approvedShortlistPath: join(topicDir, "shortlist-approved.yaml"),
    notebookSyncPath: join(topicDir, "notebook-sync.json"),
    transcriptsDir: join(topicDir, "transcripts"),
    videosDir: join(topicDir, "videos"),
    criadoresDir: join(topicDir, "criadores"),
    comparativoPath: join(topicDir, "comparativo.md"),
    cacheDir,
    catalogPath: join(cacheDir, "catalog.json"),
    shortlistPath: join(cacheDir, "shortlist.yaml"),
  };
}

export function getTranscriptPath(
  rootDir: string,
  topic: string,
  creatorSlug: string,
  publishedAt: string,
  videoId: string,
  title: string,
): string {
  const safeCreator = assertSafeSegment(creatorSlug, "creatorSlug");
  const paths = getWorkspacePaths(rootDir, topic);
  return join(paths.transcriptsDir, safeCreator, `${videoStem(publishedAt, videoId, title)}.md`);
}

export function getVideoDir(
  rootDir: string,
  topic: string,
  creatorSlug: string,
  publishedAt: string,
  videoId: string,
  title: string,
): string {
  const safeCreator = assertSafeSegment(creatorSlug, "creatorSlug");
  const paths = getWorkspacePaths(rootDir, topic);
  return join(paths.videosDir, safeCreator, videoStem(publishedAt, videoId, title));
}
