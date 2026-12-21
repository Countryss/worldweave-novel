import Dexie, { type EntityTable } from 'dexie';
import type { Story, StorySummary } from '../../types/story';

class WorldWeaveDB extends Dexie {
  stories!: EntityTable<Story, 'id'>;

  constructor() {
    super('WorldWeaveNovelDB');
    this.version(1).stores({
      stories: 'id, updatedAt, title, genre',
    });
  }
}

export const db = new WorldWeaveDB();

export async function listStorySummaries(): Promise<StorySummary[]> {
  const all = await db.stories.orderBy('updatedAt').reverse().toArray();
  return all.map((s) => ({
    id: s.id,
    title: s.title,
    genre: s.genre,
    worldTime: s.currentState.worldTime,
    location: s.currentState.observedStatus.currentLocation,
    turnCount: s.messages.filter((m) => m.role === 'assistant').length,
    updatedAt: s.updatedAt,
    revision: s.revision,
  }));
}

export async function getAllStories(): Promise<Story[]> {
  return db.stories.orderBy('updatedAt').reverse().toArray();
}

export async function getStoryById(id: string): Promise<Story | undefined> {
  return db.stories.get(id);
}

export async function saveStory(story: Story): Promise<void> {
  await db.stories.put(story);
}

export async function deleteStoryById(id: string): Promise<void> {
  await db.stories.delete(id);
}

export function exportStoryAsJson(story: Story): string {
  return JSON.stringify(
    {
      format: 'worldweave-story-v1',
      exportedAt: new Date().toISOString(),
      story,
    },
    null,
    2
  );
}

export function parseImportedStoryJson(jsonText: string): Story {
  const parsed = JSON.parse(jsonText);
  const candidate: Story = parsed?.story ?? parsed;
  if (
    !candidate ||
    typeof candidate.id !== 'string' ||
    typeof candidate.title !== 'string' ||
    !candidate.currentState ||
    !Array.isArray(candidate.messages)
  ) {
    throw new Error('有効な WorldWeave 物語JSONファイルではありません。');
  }
  return {
    ...candidate,
    updatedAt: Date.now(),
    revision: (candidate.revision ?? 0) + 1,
  };
}

export function exportStoryAsMarkdown(story: Story): string {
  const lines: string[] = [
    `# ${story.title}`,
    '',
    `> 主人公: ${story.protagonist.name} / ジャンル: ${story.genre} / 現在時刻: ${story.currentState.worldTime}`,
    '',
    '---',
    '',
  ];

  for (const msg of story.messages) {
    if (msg.role === 'system') continue;
    if (msg.role === 'user') {
      const visible = msg.parsedSegments
        ? msg.parsedSegments
            .filter((s) => s.type !== 'meta')
            .map((s) => (s.type === 'dialogue' ? `「${s.content}」` : s.content))
            .join('\n')
        : msg.content;
      if (visible.trim()) {
        lines.push(`*${visible.trim()}*`, '');
      }
    } else {
      lines.push(msg.content.trim(), '');
    }
  }

  return lines.join('\n');
}
