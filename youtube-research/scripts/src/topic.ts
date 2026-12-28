import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { getWorkspacePaths } from "./paths";
import type { ApprovedShortlistFile, TopicConfig } from "./types";

export async function initTopic(
  rootDir: string,
  topic: string,
  options?: { title?: string },
): Promise<string> {
  const paths = getWorkspacePaths(rootDir, topic);
  if (existsSync(paths.topicYamlPath)) {
    return paths.topicYamlPath;
  }

  const starter: TopicConfig = {
    topic,
    language: "pt-BR",
    country: "BR",
    targetPerCreator: 10,
    minDurationSeconds: 180,
    maxDurationSeconds: 5400,
    notebook: {
      title: options?.title?.trim() || `Research — ${topic}`,
    },
    creators: [
      {
        slug: "example-creator",
        name: "Example Creator",
        handle: "@ExampleHandle",
        role: "especialista",
      },
    ],
    subtopics: [
      {
        slug: "fundamentos",
        label: "Fundamentos",
        keywords: ["como escolher", "guia", "fundamentos", "tesouro"],
      },
    ],
    includeSignals: ["como escolher", "como funciona", "diferença", "guia", "passo a passo"],
    excludeSignals: ["urgente", "hoje", "plantão", "notícias da semana"],
  };

  mkdirSync(dirname(paths.topicYamlPath), { recursive: true });
  writeFileSync(paths.topicYamlPath, Bun.YAML.stringify(starter, null, 2), "utf8");
  return paths.topicYamlPath;
}

export async function loadTopicConfig(rootDir: string, topic: string): Promise<TopicConfig> {
  const paths = getWorkspacePaths(rootDir, topic);
  if (!existsSync(paths.topicYamlPath)) {
    throw new Error(`Topic config not found at ${paths.topicYamlPath}. Run: yt-research init ${topic}`);
  }

  const parsed = Bun.YAML.parse(readFileSync(paths.topicYamlPath, "utf8")) as Partial<TopicConfig> | null;
  if (!parsed || typeof parsed !== "object") {
    throw new Error(`Invalid YAML in ${paths.topicYamlPath}`);
  }
  if (!parsed.topic || typeof parsed.topic !== "string") {
    throw new Error(`Missing required field "topic" in ${paths.topicYamlPath}`);
  }
  if (!Array.isArray(parsed.creators) || parsed.creators.length === 0) {
    throw new Error(`Missing required non-empty "creators" array in ${paths.topicYamlPath}`);
  }
  if (typeof parsed.targetPerCreator !== "number" || parsed.targetPerCreator <= 0) {
    throw new Error(`Missing valid positive "targetPerCreator" in ${paths.topicYamlPath}`);
  }
  if (!parsed.notebook?.title || typeof parsed.notebook.title !== "string") {
    throw new Error(`Missing required field "notebook.title" in ${paths.topicYamlPath}`);
  }

  return {
    topic: parsed.topic,
    language: parsed.language ?? "pt-BR",
    country: parsed.country ?? "BR",
    gcpProject: typeof parsed.gcpProject === "string" ? parsed.gcpProject.trim() : undefined,
    regulatoryContext: parsed.regulatoryContext,
    targetPerCreator: parsed.targetPerCreator,
    minDurationSeconds: parsed.minDurationSeconds ?? 180,
    maxDurationSeconds: parsed.maxDurationSeconds ?? 5400,
    notebook: { title: parsed.notebook.title },
    creators: parsed.creators,
    subtopics: Array.isArray(parsed.subtopics) ? parsed.subtopics : [],
    includeSignals: Array.isArray(parsed.includeSignals) ? parsed.includeSignals : [],
    excludeSignals: Array.isArray(parsed.excludeSignals) ? parsed.excludeSignals : [],
  };
}

export async function saveApprovedShortlist(
  rootDir: string,
  topic: string,
  data: ApprovedShortlistFile,
): Promise<void> {
  const paths = getWorkspacePaths(rootDir, topic);
  mkdirSync(dirname(paths.approvedShortlistPath), { recursive: true });
  writeFileSync(paths.approvedShortlistPath, Bun.YAML.stringify(data, null, 2), "utf8");
}

export async function loadApprovedShortlist(
  rootDir: string,
  topic: string,
): Promise<ApprovedShortlistFile> {
  const paths = getWorkspacePaths(rootDir, topic);
  if (!existsSync(paths.approvedShortlistPath)) {
    throw new Error(
      `Approved shortlist not found at ${paths.approvedShortlistPath}. Review .cache/${topic}/shortlist.yaml and freeze shortlist-approved.yaml first.`,
    );
  }
  const parsed = Bun.YAML.parse(readFileSync(paths.approvedShortlistPath, "utf8")) as Partial<ApprovedShortlistFile> | null;
  if (!parsed || !Array.isArray(parsed.videos)) {
    throw new Error(`Invalid approved shortlist YAML at ${paths.approvedShortlistPath}`);
  }
  const validated = parsed.videos.map((v, idx) => {
    if (!v || typeof v !== "object") {
      throw new Error(`Invalid video entry at index ${idx} in ${paths.approvedShortlistPath}`);
    }
    if (!v.videoId || typeof v.videoId !== "string") {
      throw new Error(`Missing "videoId" at index ${idx} in ${paths.approvedShortlistPath}`);
    }
    if (!v.url || typeof v.url !== "string") {
      throw new Error(`Missing "url" for video ${v.videoId} in ${paths.approvedShortlistPath}`);
    }
    if (!v.creator || typeof v.creator !== "string") {
      throw new Error(`Missing "creator" for video ${v.videoId} in ${paths.approvedShortlistPath}`);
    }
    if (!v.title || typeof v.title !== "string") {
      throw new Error(`Missing "title" for video ${v.videoId} in ${paths.approvedShortlistPath}`);
    }
    if (!v.publishedAt || typeof v.publishedAt !== "string" || Number.isNaN(new Date(v.publishedAt).getTime())) {
      throw new Error(`Invalid or missing "publishedAt" for video ${v.videoId} in ${paths.approvedShortlistPath}`);
    }
    if (typeof v.durationSeconds !== "number" || !Number.isFinite(v.durationSeconds) || v.durationSeconds <= 0) {
      throw new Error(`Invalid "durationSeconds" (must be > 0) for video ${v.videoId} in ${paths.approvedShortlistPath}`);
    }
    return {
      videoId: v.videoId,
      url: v.url,
      creator: v.creator,
      title: v.title,
      publishedAt: v.publishedAt,
      durationSeconds: v.durationSeconds,
      subtopics: Array.isArray(v.subtopics) ? v.subtopics : [],
      reason: typeof v.reason === "string" ? v.reason : "",
    };
  });

  return {
    topic: parsed.topic ?? topic,
    approvedAt: parsed.approvedAt ?? new Date().toISOString(),
    videos: validated,
  };
}
