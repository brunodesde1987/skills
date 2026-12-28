import type { CatalogVideo, CreatorConfig, TopicConfig } from "./types";

export const YOUTUBE_API_BASE = "https://youtube.googleapis.com/youtube/v3";

export type FetchFn = typeof fetch;

export function parseIsoDurationSeconds(iso: string): number {
  const match = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i.exec(iso.trim());
  if (!match) return 0;
  const days = Number(match[1] ?? 0);
  const hours = Number(match[2] ?? 0);
  const minutes = Number(match[3] ?? 0);
  const seconds = Number(match[4] ?? 0);
  return days * 86400 + hours * 3600 + minutes * 60 + seconds;
}

async function youtubeGet<T>(
  endpoint: string,
  params: Record<string, string>,
  apiKey: string,
  fetchFn: FetchFn,
): Promise<T> {
  const qs = new URLSearchParams(params);
  const url = `${YOUTUBE_API_BASE}/${endpoint}?${qs.toString()}`;
  const res = await fetchFn(url, {
    headers: { "X-Goog-Api-Key": apiKey },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`YouTube API ${endpoint} failed (HTTP ${res.status}): ${body.slice(0, 300)}`);
  }
  return (await res.json()) as T;
}

interface ChannelsListResponse {
  items?: Array<{
    id?: string;
    snippet?: { title?: string };
    contentDetails?: { relatedPlaylists?: { uploads?: string } };
  }>;
}

interface PlaylistItemsResponse {
  nextPageToken?: string;
  items?: Array<{ contentDetails?: { videoId?: string } }>;
}

interface VideosListResponse {
  items?: Array<{
    id?: string;
    snippet?: { title?: string; description?: string; publishedAt?: string };
    contentDetails?: { duration?: string };
    statistics?: { viewCount?: string };
    status?: { privacyStatus?: string };
  }>;
}

interface SearchListResponse {
  items?: Array<{ id?: { videoId?: string } }>;
}

export async function resolveChannel(
  creator: CreatorConfig,
  apiKey: string,
  fetchFn: FetchFn = fetch,
): Promise<{ channelId: string; uploadsPlaylistId: string; title: string }> {
  const params: Record<string, string> = { part: "snippet,contentDetails" };
  if (creator.channelId) {
    params.id = creator.channelId;
  } else if (creator.handle) {
    params.forHandle = creator.handle.startsWith("@") ? creator.handle : `@${creator.handle}`;
  } else {
    throw new Error(`Creator "${creator.slug}" must specify either "handle" or "channelId"`);
  }

  const data = await youtubeGet<ChannelsListResponse>("channels", params, apiKey, fetchFn);
  const item = data.items?.[0];
  const channelId = item?.id;
  const uploadsPlaylistId = item?.contentDetails?.relatedPlaylists?.uploads;
  if (!channelId || !uploadsPlaylistId) {
    throw new Error(`Channel not found for creator "${creator.slug}" (${creator.handle ?? creator.channelId})`);
  }

  return {
    channelId,
    uploadsPlaylistId,
    title: item.snippet?.title ?? creator.name,
  };
}

export async function fetchChannelUploads(
  uploadsPlaylistId: string,
  apiKey: string,
  options?: { maxVideos?: number; fetchFn?: FetchFn },
): Promise<string[]> {
  const maxVideos = options?.maxVideos ?? 300;
  const fetchFn = options?.fetchFn ?? fetch;
  const ids: string[] = [];
  let pageToken: string | undefined;

  while (ids.length < maxVideos) {
    const remaining = Math.min(50, maxVideos - ids.length);
    const params: Record<string, string> = {
      part: "contentDetails",
      playlistId: uploadsPlaylistId,
      maxResults: String(remaining),
    };
    if (pageToken) params.pageToken = pageToken;

    const data = await youtubeGet<PlaylistItemsResponse>("playlistItems", params, apiKey, fetchFn);
    for (const item of data.items ?? []) {
      const vid = item.contentDetails?.videoId;
      if (vid) ids.push(vid);
    }
    pageToken = data.nextPageToken;
    if (!pageToken || (data.items?.length ?? 0) === 0) break;
  }

  return ids;
}

export async function searchChannelVideos(
  channelId: string,
  query: string,
  apiKey: string,
  options?: { maxResults?: number; order?: "relevance" | "viewCount" | "date"; fetchFn?: FetchFn },
): Promise<string[]> {
  const fetchFn = options?.fetchFn ?? fetch;
  const data = await youtubeGet<SearchListResponse>(
    "search",
    {
      part: "id",
      channelId,
      type: "video",
      q: query,
      order: options?.order ?? "relevance",
      maxResults: String(Math.min(50, options?.maxResults ?? 25)),
    },
    apiKey,
    fetchFn,
  );
  return (data.items ?? []).map((i) => i.id?.videoId).filter((id): id is string => Boolean(id));
}

export async function fetchVideoDetails(
  videoIds: string[],
  creatorSlug: string,
  apiKey: string,
  fetchFn: FetchFn = fetch,
): Promise<CatalogVideo[]> {
  const uniqueIds = [...new Set(videoIds)];
  const videos: CatalogVideo[] = [];

  for (let i = 0; i < uniqueIds.length; i += 50) {
    const batch = uniqueIds.slice(i, i + 50);
    const data = await youtubeGet<VideosListResponse>(
      "videos",
      {
        part: "snippet,contentDetails,statistics,status",
        id: batch.join(","),
      },
      apiKey,
      fetchFn,
    );

    for (const item of data.items ?? []) {
      if (!item.id || !item.snippet?.title || !item.snippet.publishedAt) continue;
      const privacyStatus = item.status?.privacyStatus ?? "public";
      if (privacyStatus !== "public") continue;

      videos.push({
        videoId: item.id,
        url: `https://www.youtube.com/watch?v=${item.id}`,
        creator: creatorSlug,
        title: item.snippet.title,
        description: item.snippet.description ?? "",
        publishedAt: item.snippet.publishedAt,
        durationSeconds: parseIsoDurationSeconds(item.contentDetails?.duration ?? ""),
        viewCount: Number(item.statistics?.viewCount ?? 0) || 0,
        privacyStatus,
      });
    }
  }

  return videos;
}

export async function discoverTopicVideos(
  config: TopicConfig,
  apiKey: string,
  options?: { maxUploadsPerCreator?: number; fetchFn?: FetchFn },
): Promise<CatalogVideo[]> {
  const fetchFn = options?.fetchFn ?? fetch;
  const maxUploads = options?.maxUploadsPerCreator ?? 350;
  const allVideos: CatalogVideo[] = [];

  for (const creator of config.creators) {
    const channel = await resolveChannel(creator, apiKey, fetchFn);
    const ids = await fetchChannelUploads(channel.uploadsPlaylistId, apiKey, {
      maxVideos: maxUploads,
      fetchFn,
    });

    if (creator.searchQueries && creator.searchQueries.length > 0) {
      for (const query of creator.searchQueries) {
        const byRel = await searchChannelVideos(channel.channelId, query, apiKey, {
          maxResults: 25,
          order: "relevance",
          fetchFn,
        });
        ids.push(...byRel);
      }
    } else if (creator.useSearchFallback && config.subtopics.length > 0) {
      const topQuery = config.subtopics
        .slice(0, 4)
        .map((s) => s.keywords[0])
        .filter((kw): kw is string => Boolean(kw))
        .map((kw) => (kw.includes(" ") ? `"${kw}"` : kw))
        .join("|");
      if (topQuery) {
        const extra = await searchChannelVideos(channel.channelId, topQuery, apiKey, {
          maxResults: 25,
          order: "viewCount",
          fetchFn,
        });
        ids.push(...extra);
      }
    }

    const details = await fetchVideoDetails(ids, creator.slug, apiKey, fetchFn);
    allVideos.push(...details);
  }

  return allVideos;
}
