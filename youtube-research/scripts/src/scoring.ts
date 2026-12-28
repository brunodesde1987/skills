import type { CatalogVideo, ShortlistCandidate, ShortlistFile, TopicConfig } from "./types";

function normalizeText(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function containsTerm(haystack: string, rawTerm: string): boolean {
  const term = normalizeText(rawTerm).trim();
  if (!term) return false;
  if (term.length <= 3) {
    return new RegExp(`(^|[^a-z0-9])${escapeRegex(term)}([^a-z0-9]|$)`, "i").test(haystack);
  }
  return haystack.includes(term);
}

export function tagSubtopics(video: CatalogVideo, config: TopicConfig): string[] {
  const titleNorm = normalizeText(video.title);
  const descNorm = normalizeText(video.description.slice(0, 600));
  const combined = `${titleNorm}\n${descNorm}`;
  const matched: string[] = [];

  for (const sub of config.subtopics) {
    if (sub.keywords.some((kw) => containsTerm(combined, kw))) {
      matched.push(sub.slug);
    }
  }
  return matched;
}

export function scoreVideo(video: CatalogVideo, config: TopicConfig): ShortlistCandidate | null {
  if (video.privacyStatus !== "public") return null;
  if (video.durationSeconds < config.minDurationSeconds) return null;
  if (video.durationSeconds > config.maxDurationSeconds) return null;

  const titleNorm = normalizeText(video.title);
  if (titleNorm.includes("#shorts") || titleNorm.includes("#short")) return null;

  const creatorCfg = config.creators.find((c) => c.slug === video.creator);
  if (creatorCfg?.mustMatchAny && creatorCfg.mustMatchAny.length > 0) {
    const fullTextNorm = `${titleNorm}\n${normalizeText(video.description)}`;
    const matchesHost = creatorCfg.mustMatchAny.some((term) => containsTerm(fullTextNorm, term));
    if (!matchesHost) return null;
  }

  const subtopics = tagSubtopics(video, config);
  if (config.subtopics.length > 0 && subtopics.length === 0) return null;

  const descExcerptRaw = video.description.replace(/\s+/g, " ").trim().slice(0, 220);
  const combined = `${titleNorm}\n${normalizeText(descExcerptRaw)}`;

  const matchedIncludeSignals = config.includeSignals.filter((sig) => containsTerm(combined, sig));
  const matchedExcludeSignals = config.excludeSignals.filter((sig) => containsTerm(titleNorm, sig));

  let score = 0;
  // Subtopic relevance (strong bonus if keyword appears directly in title)
  for (const subSlug of subtopics) {
    const sub = config.subtopics.find((s) => s.slug === subSlug);
    const inTitle = sub?.keywords.some((kw) => containsTerm(titleNorm, kw)) ?? false;
    score += inTitle ? 16 : 8;
  }

  // Didactic vs news signals
  score += matchedIncludeSignals.length * 20;
  score -= matchedExcludeSignals.length * 30;

  // Sweet spot duration for didactic lessons (7 to 40 minutes)
  if (video.durationSeconds >= 420 && video.durationSeconds <= 2400) {
    score += 10;
  }

  // Popularity (logarithmic so viral news does not dominate didactic lessons)
  score += Math.log10(Math.max(1, video.viewCount) + 1) * 4;

  // Mild preference for post-2023 videos (more current tax/CMN context) without discarding classics
  const year = Number(video.publishedAt.slice(0, 4)) || 2020;
  if (year >= 2024) score += 8;
  else if (year === 2023) score += 4;

  return {
    videoId: video.videoId,
    url: video.url,
    creator: video.creator,
    title: video.title,
    publishedAt: video.publishedAt,
    durationSeconds: video.durationSeconds,
    viewCount: video.viewCount,
    descriptionExcerpt: descExcerptRaw,
    subtopics,
    score: Math.round(score * 10) / 10,
    matchedIncludeSignals,
    matchedExcludeSignals,
  };
}

export function buildShortlist(
  videos: CatalogVideo[],
  config: TopicConfig,
  candidatesPerCreator = Math.max(config.targetPerCreator * 2, 20),
  fetchedAt = new Date().toISOString(),
): ShortlistFile {
  const byCreator = new Map<string, ShortlistCandidate[]>();

  for (const video of videos) {
    const scored = scoreVideo(video, config);
    if (!scored) continue;
    const list = byCreator.get(scored.creator) ?? [];
    list.push(scored);
    byCreator.set(scored.creator, list);
  }

  const finalCandidates: ShortlistCandidate[] = [];

  for (const creator of config.creators) {
    const pool = (byCreator.get(creator.slug) ?? []).sort((a, b) => b.score - a.score);
    const picked: ShortlistCandidate[] = [];
    const pickedIds = new Set<string>();

    // First pass: ensure at least 1-2 top candidates per subtopic when available
    for (const sub of config.subtopics) {
      const topForSub = pool.find((c) => !pickedIds.has(c.videoId) && c.subtopics.includes(sub.slug));
      if (topForSub && picked.length < candidatesPerCreator) {
        picked.push(topForSub);
        pickedIds.add(topForSub.videoId);
      }
    }

    // Second pass: fill remaining slots by highest score
    for (const cand of pool) {
      if (picked.length >= candidatesPerCreator) break;
      if (pickedIds.has(cand.videoId)) continue;
      picked.push(cand);
      pickedIds.add(cand.videoId);
    }

    picked.sort((a, b) => b.score - a.score);
    finalCandidates.push(...picked);
  }

  return {
    topic: config.topic,
    generatedAt: new Date().toISOString(),
    fetchedAt,
    candidates: finalCandidates,
  };
}

export function formatDurationMMSS(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function formatShortlistTable(shortlist: ShortlistFile): string {
  const lines: string[] = [
    `| Criador | Data | Dur. | Views | Score | Subtemas | Título | Link |`,
    `| --- | --- | --- | ---: | ---: | --- | --- | --- |`,
  ];

  for (const c of shortlist.candidates) {
    const date = c.publishedAt.slice(0, 10);
    const dur = formatDurationMMSS(c.durationSeconds);
    const views = c.viewCount.toLocaleString("en-US");
    const subs = c.subtopics.join(", ");
    const safeTitle = c.title.replace(/\|/g, "/");
    lines.push(`| ${c.creator} | ${date} | ${dur} | ${views} | ${c.score} | ${subs} | ${safeTitle} | ${c.url} |`);
  }

  return lines.join("\n");
}
