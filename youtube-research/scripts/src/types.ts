export type CreatorRole = "especialista" | "visao-geral" | string;

export interface CreatorConfig {
  slug: string;
  name: string;
  handle?: string;
  channelId?: string;
  role: CreatorRole;
  useSearchFallback?: boolean;
  searchQueries?: string[];
  mustMatchAny?: string[];
}

export interface SubtopicConfig {
  slug: string;
  label: string;
  keywords: string[];
}

export interface NotebookConfig {
  title: string;
}

export interface TopicConfig {
  topic: string;
  language: string;
  country: string;
  gcpProject?: string;
  regulatoryContext?: string;
  targetPerCreator: number;
  minDurationSeconds: number;
  maxDurationSeconds: number;
  notebook: NotebookConfig;
  creators: CreatorConfig[];
  subtopics: SubtopicConfig[];
  includeSignals: string[];
  excludeSignals: string[];
}

export interface CatalogVideo {
  videoId: string;
  url: string;
  creator: string;
  title: string;
  description: string;
  publishedAt: string;
  durationSeconds: number;
  viewCount: number;
  privacyStatus: string;
}

export interface CatalogFile {
  topic: string;
  fetchedAt: string;
  videos: CatalogVideo[];
}

export interface ShortlistCandidate {
  videoId: string;
  url: string;
  creator: string;
  title: string;
  publishedAt: string;
  durationSeconds: number;
  viewCount: number;
  descriptionExcerpt: string;
  subtopics: string[];
  score: number;
  matchedIncludeSignals: string[];
  matchedExcludeSignals: string[];
}

export interface ShortlistFile {
  topic: string;
  generatedAt: string;
  fetchedAt: string;
  candidates: ShortlistCandidate[];
}

export interface ApprovedVideo {
  videoId: string;
  url: string;
  creator: string;
  title: string;
  publishedAt: string;
  durationSeconds: number;
  subtopics: string[];
  reason: string;
}

export interface ApprovedShortlistFile {
  topic: string;
  approvedAt: string;
  videos: ApprovedVideo[];
}

export interface NotebookSyncSourceRecord {
  sourceName: string;
  displayName: string;
  type: "youtube" | "note";
  key: string;
  sha256?: string;
  syncedAt: string;
  state?: string;
}

export interface NotebookSyncState {
  topic: string;
  notebookName: string;
  displayName: string;
  createdAt: string;
  updatedAt: string;
  sources: NotebookSyncSourceRecord[];
}

export interface TokenUsage {
  promptTokens: number;
  audioPromptTokens?: number;
  outputTokens: number;
}

export interface CostEstimate {
  model: string;
  fps: number;
  videoCount: number;
  totalDurationSeconds: number;
  estimatedInputTokens: number;
  estimatedOutputTokens: number;
  estimatedUsd: number;
}
