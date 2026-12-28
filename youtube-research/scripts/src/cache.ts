import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { getWorkspacePaths } from "./paths";
import type { CatalogFile, ShortlistFile } from "./types";

export const CACHE_TTL_DAYS = 30;
export const CACHE_WARNING_DAYS = 25;

export interface CacheStatus {
  exists: boolean;
  fetchedAt: string | null;
  ageDays: number | null;
  expired: boolean;
  warning: boolean;
  videoCount: number;
  corrupted?: boolean;
}

export async function writeCatalog(
  rootDir: string,
  topic: string,
  catalog: CatalogFile,
): Promise<string> {
  const paths = getWorkspacePaths(rootDir, topic);
  mkdirSync(dirname(paths.catalogPath), { recursive: true });
  writeFileSync(paths.catalogPath, `${JSON.stringify(catalog, null, 2)}\n`, "utf8");
  return paths.catalogPath;
}

export async function readCatalog(rootDir: string, topic: string): Promise<CatalogFile | null> {
  const paths = getWorkspacePaths(rootDir, topic);
  if (!existsSync(paths.catalogPath)) {
    return null;
  }
  return JSON.parse(readFileSync(paths.catalogPath, "utf8")) as CatalogFile;
}

function readFallbackShortlistTimestamp(shortlistPath: string): string | null {
  if (!existsSync(shortlistPath)) return null;
  try {
    const parsed = Bun.YAML.parse(readFileSync(shortlistPath, "utf8")) as Partial<ShortlistFile> | null;
    if (parsed?.fetchedAt && typeof parsed.fetchedAt === "string") return parsed.fetchedAt;
    if (parsed?.generatedAt && typeof parsed.generatedAt === "string") return parsed.generatedAt;
  } catch {
    // Fall back to filesystem mtime below
  }
  return statSync(shortlistPath).mtime.toISOString();
}

export async function getCacheStatus(
  rootDir: string,
  topic: string,
  now: Date = new Date(),
): Promise<CacheStatus> {
  const paths = getWorkspacePaths(rootDir, topic);
  let fetchedAt: string | null = null;
  let videoCount = 0;
  let corrupted = false;

  if (existsSync(paths.catalogPath)) {
    try {
      const catalog = JSON.parse(readFileSync(paths.catalogPath, "utf8")) as CatalogFile;
      fetchedAt = catalog.fetchedAt ?? null;
      videoCount = Array.isArray(catalog.videos) ? catalog.videos.length : 0;
    } catch {
      corrupted = true;
      fetchedAt = statSync(paths.catalogPath).mtime.toISOString();
    }
  } else if (existsSync(paths.shortlistPath)) {
    fetchedAt = readFallbackShortlistTimestamp(paths.shortlistPath);
  } else {
    return {
      exists: false,
      fetchedAt: null,
      ageDays: null,
      expired: false,
      warning: false,
      videoCount: 0,
    };
  }

  const fetchedMs = fetchedAt ? new Date(fetchedAt).getTime() : Number.NaN;
  const ageDays = Number.isNaN(fetchedMs)
    ? CACHE_TTL_DAYS + 1
    : Math.max(0, (now.getTime() - fetchedMs) / (1000 * 60 * 60 * 24));
  return {
    exists: true,
    fetchedAt,
    ageDays: Math.round(ageDays * 10) / 10,
    expired: corrupted || ageDays > CACHE_TTL_DAYS,
    warning: !corrupted && ageDays >= CACHE_WARNING_DAYS && ageDays <= CACHE_TTL_DAYS,
    videoCount,
    ...(corrupted ? { corrupted: true } : {}),
  };
}

export async function pruneCache(
  rootDir: string,
  topic: string,
  options?: { all?: boolean; now?: Date },
): Promise<{ removed: string[]; kept: string[] }> {
  const paths = getWorkspacePaths(rootDir, topic);
  const shouldRemove = Boolean(options?.all) || (await getCacheStatus(rootDir, topic, options?.now ?? new Date())).expired;

  const targets = [paths.catalogPath, paths.shortlistPath];
  const removed: string[] = [];
  const kept: string[] = [];

  for (const file of targets) {
    if (!existsSync(file)) continue;
    if (shouldRemove) {
      rmSync(file, { force: true });
      removed.push(file);
    } else {
      kept.push(file);
    }
  }

  return { removed, kept };
}
