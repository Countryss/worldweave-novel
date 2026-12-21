import type { Story } from '../../types/story';
import type { UserTemplate, WorldTemplate } from '../../types/openrouter';

const GITHUB_API = 'https://api.github.com';
const INDEX_FILENAME = 'worldweave_index.json';
const TEMPLATES_FILENAME = 'worldweave_templates.json';

export interface SyncedTemplatesBundle {
  version: 1;
  globalStoryNotes: string;
  globalNotesUpdatedAt: number;
  worldTemplates: WorldTemplate[];
  userTemplates: UserTemplate[];
  deletedTemplateIds: string[];
  updatedAt: number;
}

/**
 * Merges local and remote global settings + world/user templates safely without losing data.
 * Never includes API keys or tokens.
 */
export function mergeTemplatesBundles(
  local: Omit<SyncedTemplatesBundle, 'version' | 'updatedAt'>,
  remote: Partial<SyncedTemplatesBundle> | null
): {
  merged: SyncedTemplatesBundle;
  shouldPush: boolean;
  shouldApplyLocal: boolean;
} {
  if (!remote) {
    const hasLocalContent =
      Boolean(local.globalStoryNotes.trim()) ||
      local.worldTemplates.length > 0 ||
      local.userTemplates.length > 0 ||
      local.deletedTemplateIds.length > 0;
    return {
      merged: {
        version: 1,
        ...local,
        updatedAt: Date.now(),
      },
      shouldPush: hasLocalContent,
      shouldApplyLocal: false,
    };
  }

  const remoteWorld = Array.isArray(remote.worldTemplates) ? remote.worldTemplates : [];
  const remoteUser = Array.isArray(remote.userTemplates) ? remote.userTemplates : [];
  const remoteDeleted = Array.isArray(remote.deletedTemplateIds) ? remote.deletedTemplateIds : [];
  const remoteNotes = typeof remote.globalStoryNotes === 'string' ? remote.globalStoryNotes : '';
  const remoteNotesTs =
    typeof remote.globalNotesUpdatedAt === 'number' ? remote.globalNotesUpdatedAt : 0;

  // Union tombstones (keep last 200)
  const deletedSet = new Set([...local.deletedTemplateIds, ...remoteDeleted]);

  // Helper to merge template lists by id using latest updatedAt, respecting tombstones
  function mergeById<T extends { id: string; updatedAt: number }>(
    localList: T[],
    remoteList: T[]
  ): T[] {
    const map = new Map<string, T>();
    for (const item of remoteList) {
      if (!deletedSet.has(item.id)) map.set(item.id, item);
    }
    for (const item of localList) {
      if (deletedSet.has(item.id)) continue;
      const existing = map.get(item.id);
      if (!existing || item.updatedAt >= existing.updatedAt) {
        map.set(item.id, item);
      }
    }
    return Array.from(map.values()).sort((a, b) => b.updatedAt - a.updatedAt);
  }

  const mergedWorld = mergeById(local.worldTemplates, remoteWorld);
  const mergedUser = mergeById(local.userTemplates, remoteUser);

  // Merge globalStoryNotes by latest timestamp (or non-empty if one side is untouched)
  let mergedNotes = local.globalStoryNotes;
  let mergedNotesTs = local.globalNotesUpdatedAt;
  if (remoteNotesTs > local.globalNotesUpdatedAt) {
    mergedNotes = remoteNotes;
    mergedNotesTs = remoteNotesTs;
  } else if (
    remoteNotesTs === local.globalNotesUpdatedAt &&
    !local.globalStoryNotes.trim() &&
    remoteNotes.trim()
  ) {
    mergedNotes = remoteNotes;
    mergedNotesTs = remoteNotesTs;
  }

  const mergedDeleted = Array.from(deletedSet).slice(-200);

  const merged: SyncedTemplatesBundle = {
    version: 1,
    globalStoryNotes: mergedNotes,
    globalNotesUpdatedAt: mergedNotesTs,
    worldTemplates: mergedWorld,
    userTemplates: mergedUser,
    deletedTemplateIds: mergedDeleted,
    updatedAt: Date.now(),
  };

  const localSignature = JSON.stringify({
    n: local.globalStoryNotes,
    t: local.globalNotesUpdatedAt,
    w: local.worldTemplates,
    u: local.userTemplates,
    d: local.deletedTemplateIds,
  });
  const remoteSignature = JSON.stringify({
    n: remoteNotes,
    t: remoteNotesTs,
    w: remoteWorld,
    u: remoteUser,
    d: remoteDeleted,
  });
  const mergedSignature = JSON.stringify({
    n: merged.globalStoryNotes,
    t: merged.globalNotesUpdatedAt,
    w: merged.worldTemplates,
    u: merged.userTemplates,
    d: merged.deletedTemplateIds,
  });

  return {
    merged,
    shouldPush: mergedSignature !== remoteSignature,
    shouldApplyLocal: mergedSignature !== localSignature,
  };
}

export interface GistIndexEntry {
  id: string;
  title: string;
  updatedAt: number;
  revision: number;
}

export interface GistIndexFile {
  version: 1;
  updatedAt: number;
  stories: GistIndexEntry[];
}

export interface GistConflictInfo {
  storyId: string;
  storyTitle: string;
  localRevision: number;
  remoteRevision: number;
  localUpdatedAt: number;
  remoteUpdatedAt: number;
  remoteStory: Story;
}

export interface GistSyncResult {
  gistId: string;
  pushed: number;
  pulled: number;
  conflicts: GistConflictInfo[];
  syncedTemplates?: SyncedTemplatesBundle;
  syncedAt: number;
}

function storyFileName(storyId: string): string {
  const safe = storyId.replace(/[^a-zA-Z0-9_-]/g, '_');
  return `story_${safe}.json`;
}

function authHeaders(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token.trim()}`,
    Accept: 'application/vnd.github+json',
    'Content-Type': 'application/json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
}

interface RawGistResponse {
  id: string;
  updated_at: string;
  files: Record<
    string,
    {
      filename: string;
      content?: string;
      truncated?: boolean;
      raw_url?: string;
    }
  >;
}

async function fetchGistFileContent(
  file: RawGistResponse['files'][string]
): Promise<string> {
  if (!file.truncated && typeof file.content === 'string') {
    return file.content;
  }
  if (file.raw_url) {
    const res = await fetch(file.raw_url);
    if (!res.ok) throw new Error(`Gistファイル取得失敗 (HTTP ${res.status})`);
    return res.text();
  }
  return file.content ?? '';
}

/**
 * Finds an existing WorldWeave private Gist or creates a new private Gist.
 */
export async function ensurePrivateGist(
  token: string,
  existingGistId?: string
): Promise<RawGistResponse> {
  if (existingGistId?.trim()) {
    const res = await fetch(`${GITHUB_API}/gists/${existingGistId.trim()}`, {
      headers: authHeaders(token),
    });
    if (res.ok) {
      return (await res.json()) as RawGistResponse;
    }
    if (res.status !== 404) {
      throw new Error(`Gist取得エラー (HTTP ${res.status}): トークン権限(gist)を確認してください。`);
    }
  }

  // Search user's gists for an existing worldweave_index.json
  const listRes = await fetch(`${GITHUB_API}/gists?per_page=30`, {
    headers: authHeaders(token),
  });
  if (!listRes.ok) {
    throw new Error(`GitHub Gist認証エラー (HTTP ${listRes.status}): PATの有効性と gist スコープを確認してください。`);
  }
  const gists = (await listRes.json()) as Array<{
    id: string;
    files: Record<string, unknown>;
  }>;
  const found = gists.find((g) => g.files && INDEX_FILENAME in g.files);
  if (found) {
    const fullRes = await fetch(`${GITHUB_API}/gists/${found.id}`, {
      headers: authHeaders(token),
    });
    if (fullRes.ok) {
      return (await fullRes.json()) as RawGistResponse;
    }
  }

  // Create a new PRIVATE gist (public: false strictly enforced)
  const initialIndex: GistIndexFile = {
    version: 1,
    updatedAt: Date.now(),
    stories: [],
  };

  const createRes = await fetch(`${GITHUB_API}/gists`, {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify({
      description: 'WorldWeave Novel — Private Story Sync Storage (Do not share)',
      public: false,
      files: {
        [INDEX_FILENAME]: {
          content: JSON.stringify(initialIndex, null, 2),
        },
      },
    }),
  });

  if (!createRes.ok) {
    throw new Error(`非公開Gistの作成に失敗しました (HTTP ${createRes.status})`);
  }

  return (await createRes.json()) as RawGistResponse;
}

/**
 * Bidirectional sync with optimistic concurrency control.
 * Never writes API keys or tokens to Gist — only Story data & global/world/user templates.
 */
export async function syncStoriesWithGist(
  token: string,
  gistId: string | undefined,
  localStories: Story[],
  onSaveLocal: (story: Story) => Promise<void>,
  forcePushStoryIds?: Set<string>,
  localTemplates?: Omit<SyncedTemplatesBundle, 'version' | 'updatedAt'>
): Promise<GistSyncResult> {
  const gist = await ensurePrivateGist(token, gistId);

  // Parse remote stories and optional remote templates bundle
  const remoteMap = new Map<string, Story>();
  let remoteTemplates: Partial<SyncedTemplatesBundle> | null = null;
  for (const [filename, fileObj] of Object.entries(gist.files ?? {})) {
    if (filename === TEMPLATES_FILENAME) {
      try {
        const content = await fetchGistFileContent(fileObj);
        remoteTemplates = JSON.parse(content) as Partial<SyncedTemplatesBundle>;
      } catch {
        // Ignore malformed templates file safely
      }
      continue;
    }
    if (!filename.startsWith('story_') || !filename.endsWith('.json')) continue;
    try {
      const content = await fetchGistFileContent(fileObj);
      const parsed = JSON.parse(content) as Story;
      if (parsed?.id) {
        remoteMap.set(parsed.id, parsed);
      }
    } catch {
      // Skip malformed remote files safely
    }
  }

  const localMap = new Map(localStories.map((s) => [s.id, s]));
  const filesToPatch: Record<string, { content: string } | null> = {};
  const conflicts: GistConflictInfo[] = [];
  let pushed = 0;
  let pulled = 0;

  let syncedTemplates: SyncedTemplatesBundle | undefined;
  if (localTemplates) {
    const { merged, shouldPush, shouldApplyLocal } = mergeTemplatesBundles(
      localTemplates,
      remoteTemplates
    );
    if (shouldPush) {
      filesToPatch[TEMPLATES_FILENAME] = { content: JSON.stringify(merged, null, 2) };
    }
    if (shouldApplyLocal) {
      syncedTemplates = merged;
    }
  }

  const mergedSummaries: GistIndexEntry[] = [];

  // Process all known story IDs across local and remote
  const allIds = new Set([...localMap.keys(), ...remoteMap.keys()]);

  for (const id of allIds) {
    const local = localMap.get(id);
    const remote = remoteMap.get(id);

    if (local && !remote) {
      filesToPatch[storyFileName(id)] = { content: JSON.stringify(local) };
      pushed += 1;
      mergedSummaries.push({
        id: local.id,
        title: local.title,
        updatedAt: local.updatedAt,
        revision: local.revision,
      });
    } else if (!local && remote) {
      await onSaveLocal(remote);
      pulled += 1;
      mergedSummaries.push({
        id: remote.id,
        title: remote.title,
        updatedAt: remote.updatedAt,
        revision: remote.revision,
      });
    } else if (local && remote) {
      if (forcePushStoryIds?.has(id)) {
        const bumped: Story = {
          ...local,
          revision: Math.max(local.revision, remote.revision) + 1,
          updatedAt: Date.now(),
        };
        await onSaveLocal(bumped);
        filesToPatch[storyFileName(id)] = { content: JSON.stringify(bumped) };
        pushed += 1;
        mergedSummaries.push({
          id: bumped.id,
          title: bumped.title,
          updatedAt: bumped.updatedAt,
          revision: bumped.revision,
        });
      } else if (local.revision === remote.revision) {
        if (local.updatedAt === remote.updatedAt) {
          mergedSummaries.push({
            id: local.id,
            title: local.title,
            updatedAt: local.updatedAt,
            revision: local.revision,
          });
        } else {
          // Same revision but diverged timestamps -> conflict
          conflicts.push({
            storyId: id,
            storyTitle: local.title,
            localRevision: local.revision,
            remoteRevision: remote.revision,
            localUpdatedAt: local.updatedAt,
            remoteUpdatedAt: remote.updatedAt,
            remoteStory: remote,
          });
          mergedSummaries.push({
            id: remote.id,
            title: remote.title,
            updatedAt: remote.updatedAt,
            revision: remote.revision,
          });
        }
      } else if (local.revision > remote.revision) {
        // Local is strictly ahead
        if (remote.updatedAt > local.updatedAt + 5000) {
          conflicts.push({
            storyId: id,
            storyTitle: local.title,
            localRevision: local.revision,
            remoteRevision: remote.revision,
            localUpdatedAt: local.updatedAt,
            remoteUpdatedAt: remote.updatedAt,
            remoteStory: remote,
          });
          mergedSummaries.push({
            id: remote.id,
            title: remote.title,
            updatedAt: remote.updatedAt,
            revision: remote.revision,
          });
        } else {
          filesToPatch[storyFileName(id)] = { content: JSON.stringify(local) };
          pushed += 1;
          mergedSummaries.push({
            id: local.id,
            title: local.title,
            updatedAt: local.updatedAt,
            revision: local.revision,
          });
        }
      } else {
        // Remote revision is newer -> pull safely
        await onSaveLocal(remote);
        pulled += 1;
        mergedSummaries.push({
          id: remote.id,
          title: remote.title,
          updatedAt: remote.updatedAt,
          revision: remote.revision,
        });
      }
    }
  }

  if (Object.keys(filesToPatch).length > 0) {
    const nextIndex: GistIndexFile = {
      version: 1,
      updatedAt: Date.now(),
      stories: mergedSummaries,
    };
    filesToPatch[INDEX_FILENAME] = { content: JSON.stringify(nextIndex, null, 2) };

    const patchRes = await fetch(`${GITHUB_API}/gists/${gist.id}`, {
      method: 'PATCH',
      headers: authHeaders(token),
      body: JSON.stringify({ files: filesToPatch }),
    });

    if (!patchRes.ok) {
      throw new Error(`Gist更新エラー (HTTP ${patchRes.status})`);
    }
  }

  return {
    gistId: gist.id,
    pushed,
    pulled,
    conflicts,
    syncedTemplates,
    syncedAt: Date.now(),
  };
}

export async function deleteStoryFromGist(
  token: string,
  gistId: string,
  storyId: string
): Promise<void> {
  if (!token.trim() || !gistId.trim()) return;
  await fetch(`${GITHUB_API}/gists/${gistId.trim()}`, {
    method: 'PATCH',
    headers: authHeaders(token),
    body: JSON.stringify({
      files: {
        [storyFileName(storyId)]: null,
      },
    }),
  });
}
