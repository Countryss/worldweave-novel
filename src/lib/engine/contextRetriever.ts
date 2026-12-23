import type {
  CausalityEntry,
  Character,
  LoreEntry,
  Story,
  TrueEventEntry,
} from '../../types/story';

export interface RetrievedContext {
  relevantLore: LoreEntry[];
  relevantCharacters: Character[];
  activeCausalities: CausalityEntry[];
  recentEvents: TrueEventEntry[];
  relevantArchives: string[];
  stats: {
    totalLore: number;
    selectedLore: number;
    totalChars: number;
    selectedChars: number;
    totalEvents: number;
    selectedEvents: number;
  };
}

/**
 * Extracts search terms from Japanese/English text without external NLP dependencies.
 * Captures space-separated words AND Kanji/Katakana/alphanumeric runs (2+ chars) for Japanese.
 */
function extractQueryTerms(text: string): string[] {
  const unique = new Set<string>();
  const normalized = text
    .replace(/[「」『』（）()【】*#、。！？!?.,\s]+/g, ' ')
    .trim();

  if (!normalized) return [];

  for (const tok of normalized.split(' ')) {
    if (tok.length >= 2) unique.add(tok.toLowerCase());
  }

  // Extract Japanese Kanji, Katakana, and ASCII runs (2+ chars)
  const jpRuns = text.match(/[\u4E00-\u9FFF]{2,}|[\u30A0-\u30FF]{2,}|[a-zA-Z0-9_-]{3,}/g) ?? [];
  for (const run of jpRuns) {
    unique.add(run.toLowerCase());
  }

  return Array.from(unique);
}

function scoreTextMatch(haystack: string, terms: string[], queryCorpusLower?: string, keywords?: string[]): number {
  if (!haystack && (!keywords || keywords.length === 0)) return 0;
  const lower = haystack.toLowerCase();
  let score = 0;
  for (const term of terms) {
    if (lower.includes(term)) {
      score += term.length >= 3 ? 3 : 2;
    }
  }
  if (queryCorpusLower && keywords) {
    for (const kw of keywords) {
      if (kw.length >= 2 && queryCorpusLower.includes(kw.toLowerCase())) {
        score += 5;
      }
    }
  }
  return score;
}

/**
 * Layer 0 Context Retriever:
 * Selects only the relevant world lore, characters, active causalities, and recent/archived events
 * needed for the current turn, preventing token bloat in Step 1 and Step 2.
 */
export function retrieveRelevantContext(
  story: Story,
  userInput: string,
  options?: {
    maxLore?: number;
    maxCharacters?: number;
    maxCausalities?: number;
    maxRecentEvents?: number;
    maxArchives?: number;
  }
): RetrievedContext {
  const maxLore = options?.maxLore ?? 14;
  const maxCharacters = options?.maxCharacters ?? 12;
  const maxCausalities = options?.maxCausalities ?? 12;
  const maxRecentEvents = options?.maxRecentEvents ?? 18;
  const maxArchives = options?.maxArchives ?? 5;

  const state = story.currentState;
  const currentLocation = state.observedStatus.currentLocation;
  const recentAssistantText = story.messages
    .filter((m) => m.role === 'assistant')
    .slice(-2)
    .map((m) => m.content)
    .join('\n');

  const queryCorpus = [
    userInput,
    currentLocation,
    state.observedStatus.summary,
    state.observedStatus.activeNpcs.join(' '),
    recentAssistantText.slice(-600),
  ].join(' ');

  const terms = extractQueryTerms(queryCorpus);
  const queryCorpusLower = queryCorpus.toLowerCase();

  // 1. Score & select World Lore (always include core/recent + keyword matches)
  const scoredLore = state.worldLore.map((entry, idx) => {
    let score = scoreTextMatch(
      `${entry.category} ${entry.content} ${entry.keywords.join(' ')}`,
      terms,
      queryCorpusLower,
      entry.keywords
    );
    // Boost foundational lore (turn 0) slightly so world rules stay consistent
    if (entry.createdTurn === 0) score += 2;
    // Slight recency boost
    score += Math.min(2, idx / Math.max(1, state.worldLore.length));
    return { entry, score };
  });
  scoredLore.sort((a, b) => b.score - a.score);
  const relevantLore = scoredLore.slice(0, maxLore).map((x) => x.entry);

  // 2. Score & select Characters (active in current location, mentioned in input/aliases, or recently seen)
  const activeNpcSet = new Set(state.observedStatus.activeNpcs);
  const scoredChars = state.characters.map((char) => {
    const namesToCheck = [char.name, ...(char.aliases ?? [])];
    const isInactive = (char.status ?? 'active') !== 'active';
    let score = 0;
    if (activeNpcSet.has(char.name)) score += 20;
    if (
      !isInactive &&
      currentLocation &&
      (char.location === currentLocation || char.observedLocation === currentLocation)
    ) {
      score += 15;
    }
    const mentionedInInput = namesToCheck.some((n) => n && userInput.includes(n));
    const mentionedInRecent = namesToCheck.some((n) => n && recentAssistantText.includes(n));
    if (mentionedInInput) score += 25;
    if (mentionedInRecent) score += 10;
    score += scoreTextMatch(`${namesToCheck.join(' ')} ${char.location} ${char.goals}`, terms);
    // Recency bonus for active characters; deprioritize deceased/departed unless explicitly mentioned
    const latestTurn = story.messages.length;
    if (!isInactive && latestTurn - char.lastSeenTurn <= 5) score += 5;
    if (isInactive && !mentionedInInput && !mentionedInRecent) score -= 12;
    return { char, score };
  });
  scoredChars.sort((a, b) => b.score - a.score);
  const relevantCharacters = scoredChars.slice(0, maxCharacters).map((x) => x.char);

  // 3. Active & triggered causalities only (resolved/expired are excluded from active simulation)
  const activeOnly = state.causalityLedger.filter(
    (c) => c.status === 'active' || c.status === 'triggered'
  );
  const scoredCausalities = activeOnly.map((c) => {
    let score = c.status === 'triggered' ? 12 : 4;
    score += scoreTextMatch(
      `${c.cause} ${c.currentState} ${c.potentialOutcome} ${c.triggerCondition}`,
      terms
    );
    return { c, score };
  });
  scoredCausalities.sort((a, b) => b.score - a.score);
  const activeCausalities = scoredCausalities.slice(0, maxCausalities).map((x) => x.c);

  // 4. Recent true events (always keep tail for chronological continuity)
  const recentEvents = state.trueEventLog.slice(-maxRecentEvents);

  // 5. Relevant archived event summaries
  const scoredArchives = state.archivedEventSummaries.map((summary, idx) => {
    const score =
      scoreTextMatch(summary, terms) +
      (idx >= state.archivedEventSummaries.length - 2 ? 3 : 0);
    return { summary, score, idx };
  });
  scoredArchives.sort((a, b) => b.score - a.score);
  const relevantArchives = scoredArchives
    .slice(0, maxArchives)
    .sort((a, b) => a.idx - b.idx)
    .map((x) => x.summary);

  return {
    relevantLore,
    relevantCharacters,
    activeCausalities,
    recentEvents,
    relevantArchives,
    stats: {
      totalLore: state.worldLore.length,
      selectedLore: relevantLore.length,
      totalChars: state.characters.length,
      selectedChars: relevantCharacters.length,
      totalEvents: state.trueEventLog.length,
      selectedEvents: recentEvents.length,
    },
  };
}
