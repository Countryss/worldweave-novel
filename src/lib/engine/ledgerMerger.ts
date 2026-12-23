import type {
  CausalityEntry,
  Character,
  Gender,
  LoreEntry,
  Story,
  TrueEventEntry,
  TurnStateDelta,
  WorldState,
} from '../../types/story';
import type { MetaCorrectionOutput, Step1Output } from '../../types/step1Schema';

export const CHECKPOINT_INTERVAL = 10;
export const EVENT_ROLLUP_THRESHOLD = 32;
export const EVENT_KEEP_RECENT = 18;

function genId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * Enforces the strict heterosexual romance / same-sex friendship rule on affinity labels.
 */
export function enforceAffinityLabelRule(
  protagonistGender: Gender,
  characterGender: Gender,
  affinity: number,
  rawLabel: string
): string {
  const isSameSex =
    (protagonistGender === 'male' && characterGender === 'male') ||
    (protagonistGender === 'female' && characterGender === 'female');

  if (!isSameSex) {
    return rawLabel || defaultAffinityLabel(affinity, false);
  }

  const romanticPattern = /(恋愛|恋人|愛し合って|愛情|恋心|溺愛|狂信的な愛|ロマンス|交際)/g;
  if (romanticPattern.test(rawLabel)) {
    if (affinity >= 85) {
      return rawLabel.replace(romanticPattern, '無二の親友・絶対的な信頼');
    }
    if (affinity >= 60) {
      return rawLabel.replace(romanticPattern, '硬い友情・深い信頼');
    }
    return rawLabel.replace(romanticPattern, '良き友人としての信頼');
  }

  return rawLabel || defaultAffinityLabel(affinity, true);
}

export function defaultAffinityLabel(affinity: number, isSameSex: boolean): string {
  if (affinity <= -75) return '激しい憎悪を抱いている';
  if (affinity <= -35) return '強い敵意・警戒心を抱いている';
  if (affinity <= -10) return '少し訝しんでいる';
  if (affinity < 15) return 'ほぼ他人・関心は薄い';
  if (affinity < 45) return '好意的な知人';
  if (affinity < 75) return isSameSex ? '信頼できる友人・仲間' : '強い好意を寄せている';
  return isSameSex ? '硬い友情・無二の親友' : '深い恋愛関係・強い愛情';
}

export function describeSkillLevel(level: number): string {
  if (level >= 95) return '人類の頂点級';
  if (level >= 85) return '達人・極めて優秀';
  if (level >= 70) return '優秀なプロ';
  if (level >= 50) return '一般の熟練者';
  if (level >= 25) return '見習い・初級';
  return '素人・素質乏しい';
}

export function cloneWorldState(state: WorldState): WorldState {
  return structuredClone(state);
}

function parseTrueEventLine(
  line: string,
  fallbackTimestamp: string,
  turn: number,
  knownNames: string[]
): TrueEventEntry {
  const trimmed = line.trim();
  const isHidden = /\[裏\]|【裏】/.test(trimmed);
  const timeMatch = trimmed.match(/^(\d{1,2}\/\d{1,2}\s+\d{1,2}:\d{2}|\d+日目\s*\d{1,2}:\d{2})/);
  const timestamp = timeMatch ? timeMatch[1] : fallbackTimestamp;
  const cleanedSummary = trimmed
    .replace(/^(\d{1,2}\/\d{1,2}\s+\d{1,2}:\d{2}|\d+日目\s*\d{1,2}:\d{2})\s*/, '')
    .replace(/^(\[表\]|\[裏\]|【表】|【裏】)\s*/, '')
    .trim();

  const involvedNames = knownNames.filter((name) => cleanedSummary.includes(name));

  return {
    id: genId('ev'),
    timestamp,
    visibility: isHidden ? 'hidden' : 'public',
    summary: cleanedSummary || trimmed,
    involvedNames,
    turn,
  };
}

function nonEmptyStr(nextVal: string | undefined, fallback: string): string {
  const trimmed = nextVal?.trim();
  return trimmed ? trimmed : fallback;
}

function findMatchingCharacterIndex(characters: Character[], rawName: string): number {
  const name = rawName.trim();
  if (!name) return -1;
  const exactIdx = characters.findIndex((c) => c.name.trim() === name);
  if (exactIdx !== -1) return exactIdx;

  // Unambiguous prefix/contains match (e.g. "エリス" <-> "エリス・ヴァレン")
  const sepMatches = characters
    .map((c, idx) => ({ c, idx }))
    .filter(({ c }) => {
      const existing = c.name.trim();
      return (
        existing.startsWith(`${name}・`) ||
        existing.startsWith(`${name} `) ||
        existing.startsWith(`${name}　`) ||
        name.startsWith(`${existing}・`) ||
        name.startsWith(`${existing} `) ||
        name.startsWith(`${existing}　`)
      );
    });
  if (sepMatches.length === 1) return sepMatches[0].idx;
  return -1;
}

export interface ApplyStep1Options {
  protagonistName?: string;
  markUpdatedCharsMet?: boolean;
}

/**
 * Merges Step 1 (or Meta Correction) output into the current WorldState
 * and returns both the next WorldState and a compact TurnStateDelta.
 */
export function applyStep1Update(
  currentState: WorldState,
  output: Step1Output | MetaCorrectionOutput,
  protagonistGender: Gender,
  turnNumber: number,
  options?: ApplyStep1Options
): { nextState: WorldState; delta: TurnStateDelta } {
  const next = cloneWorldState(currentState);
  const delta: TurnStateDelta = {};
  const protagonistNameTrimmed = options?.protagonistName?.trim() || '';

  // 1. World time (only present in Step1Output)
  if ('time_advance' in output && output.time_advance?.new_world_time?.trim()) {
    next.worldTime = output.time_advance.new_world_time.trim();
    delta.worldTime = next.worldTime;
  }

  // 2. World lore additions
  const addedLore: LoreEntry[] = [];
  for (const item of output.world_lore_additions ?? []) {
    const content = typeof item === 'string' ? item.trim() : item.content.trim();
    if (!content) continue;
    // Deduplicate exact or near-exact entries
    if (next.worldLore.some((l) => l.content === content)) continue;
    const entry: LoreEntry = {
      id: genId('lore'),
      category: typeof item === 'string' ? '世界設定' : item.category || '世界設定',
      content,
      keywords: typeof item === 'string' ? [] : item.keywords ?? [],
      createdTurn: turnNumber,
    };
    next.worldLore.push(entry);
    addedLore.push(entry);
  }
  if (addedLore.length > 0) delta.addedLore = addedLore;

  // 3. Character updates (merge by name, skipping protagonist self-entries)
  const upsertedChars: Character[] = [];
  for (const cu of output.character_updates ?? []) {
    const trimmedName = cu.name.trim();
    if (!trimmedName) continue;
    if (protagonistNameTrimmed && trimmedName === protagonistNameTrimmed) continue;

    const existingIdx = findMatchingCharacterIndex(next.characters, trimmedName);
    if (existingIdx !== -1) {
      const prev = next.characters[existingIdx];
      const gender = cu.gender ?? prev.gender;
      const affinity = cu.affinity !== undefined ? Math.max(-100, Math.min(100, cu.affinity)) : prev.affinity;
      const rawLabel = nonEmptyStr(cu.affinity_label, prev.affinityLabel);
      const safeLabel = enforceAffinityLabelRule(protagonistGender, gender, affinity, rawLabel);

      // Merge skills by name
      const mergedSkills = [...prev.skills];
      if (cu.skills && cu.skills.length > 0) {
        for (const sk of cu.skills) {
          const skIdx = mergedSkills.findIndex((s) => s.name === sk.name);
          if (skIdx !== -1) {
            mergedSkills[skIdx] = { name: sk.name, level: Math.max(1, Math.min(100, sk.level)) };
          } else {
            mergedSkills.push({ name: sk.name, level: Math.max(1, Math.min(100, sk.level)) });
          }
        }
      }

      const updated: Character = {
        ...prev,
        gender,
        skills: mergedSkills,
        affinity,
        affinityLabel: safeLabel,
        location: nonEmptyStr(cu.location, prev.location),
        observedLocation: nonEmptyStr(cu.observed_location, prev.observedLocation),
        values: nonEmptyStr(cu.values, prev.values),
        goals: nonEmptyStr(cu.goals, prev.goals),
        speechStyle: nonEmptyStr(cu.speech_style, prev.speechStyle),
        observedState: nonEmptyStr(cu.observed_state, prev.observedState),
        hiddenState: nonEmptyStr(cu.hidden_state, prev.hiddenState),
        met: cu.met ?? (options?.markUpdatedCharsMet ? true : prev.met),
        lastSeenTurn: turnNumber,
      };
      next.characters[existingIdx] = updated;
      upsertedChars.push(updated);
    } else {
      const gender: Gender = cu.gender ?? 'other';
      const affinity = cu.affinity !== undefined ? Math.max(-100, Math.min(100, cu.affinity)) : 0;
      const safeLabel = enforceAffinityLabelRule(
        protagonistGender,
        gender,
        affinity,
        cu.affinity_label?.trim() || ''
      );
      const created: Character = {
        id: genId('char'),
        name: trimmedName,
        gender,
        skills: (cu.skills ?? []).map((s) => ({
          name: s.name,
          level: Math.max(1, Math.min(100, s.level)),
        })),
        affinity,
        affinityLabel: safeLabel,
        location: cu.location?.trim() || next.observedStatus.currentLocation,
        observedLocation:
          cu.observed_location?.trim() || cu.location?.trim() || next.observedStatus.currentLocation,
        values: cu.values?.trim() || '独自の価値観で行動する',
        goals: cu.goals?.trim() || '不明',
        speechStyle: cu.speech_style?.trim() || '自然な口調',
        observedState: cu.observed_state?.trim() || '姿を確認した',
        hiddenState: cu.hidden_state?.trim() || '',
        met: cu.met ?? true,
        lastSeenTurn: turnNumber,
      };
      next.characters.push(created);
      upsertedChars.push(created);
    }
  }
  if (upsertedChars.length > 0) delta.upsertedCharacters = upsertedChars;

  // 4. True event log additions + automatic rollup compression when log grows large
  const knownNames = next.characters.map((c) => c.name);
  const addedEvents: TrueEventEntry[] = [];
  for (const rawLine of output.true_event_log_additions ?? []) {
    if (!rawLine.trim()) continue;
    const ev = parseTrueEventLine(rawLine, next.worldTime, turnNumber, knownNames);
    next.trueEventLog.push(ev);
    addedEvents.push(ev);
  }
  if (addedEvents.length > 0) delta.addedEvents = addedEvents;

  if (next.trueEventLog.length > EVENT_ROLLUP_THRESHOLD) {
    const excessCount = next.trueEventLog.length - EVENT_KEEP_RECENT;
    const toArchive = next.trueEventLog.splice(0, excessCount);
    const firstTs = toArchive[0]?.timestamp ?? '';
    const lastTs = toArchive[toArchive.length - 1]?.timestamp ?? '';
    const digestLines = toArchive.map(
      (e) => `${e.visibility === 'hidden' ? '[裏]' : '[表]'}${e.summary}`
    );
    const summaryText = `【過去記録 ${firstTs}〜${lastTs}】${digestLines.join(' ／ ')}`;
    next.archivedEventSummaries.push(summaryText);
    delta.archivedSummaryAdded = summaryText;
    delta.archivedEventCount = excessCount;
  }

  // 5. Causality updates
  const upsertedCausality: CausalityEntry[] = [];
  const removedCausalityIds: string[] = [];
  for (const c of output.causality_updates ?? []) {
    const idx = next.causalityLedger.findIndex((item) => item.id === c.id);
    if (c.action === 'delete') {
      if (idx !== -1) {
        next.causalityLedger.splice(idx, 1);
        removedCausalityIds.push(c.id);
      }
      continue;
    }

    const derivedStatus =
      c.status ??
      (c.action === 'resolve' ? 'resolved' : c.action === 'expire' ? 'expired' : 'active');

    if (idx !== -1) {
      const prev = next.causalityLedger[idx];
      const updated: CausalityEntry = {
        ...prev,
        cause: c.cause || prev.cause,
        currentState: c.current_state || prev.currentState,
        potentialOutcome: c.potential_outcome || prev.potentialOutcome,
        triggerCondition: c.trigger_condition || prev.triggerCondition,
        status: derivedStatus,
        updatedTurn: turnNumber,
      };
      next.causalityLedger[idx] = updated;
      upsertedCausality.push(updated);
    } else {
      const created: CausalityEntry = {
        id: c.id,
        cause: c.cause || '進行中の因果',
        currentState: c.current_state || '',
        potentialOutcome: c.potential_outcome || '',
        triggerCondition: c.trigger_condition || '',
        status: derivedStatus,
        updatedTurn: turnNumber,
      };
      next.causalityLedger.push(created);
      upsertedCausality.push(created);
    }
  }
  if (upsertedCausality.length > 0) delta.upsertedCausality = upsertedCausality;
  if (removedCausalityIds.length > 0) delta.removedCausalityIds = removedCausalityIds;

  // 6. Observed status update (Fog of War surface)
  const prevSummary = currentState.observedStatus.summary.trim();
  const prevLocation = currentState.observedStatus.currentLocation.trim();
  const osu = output.observed_status_update;

  const nextLocation = osu?.current_location?.trim() || prevLocation;
  let nextSummary = osu?.summary?.trim() || '';
  const rawNextActiveNpcs =
    osu?.active_npcs !== undefined
      ? osu.active_npcs
      : 'writer_brief' in output &&
          output.writer_brief?.active_characters &&
          output.writer_brief.active_characters.length > 0
        ? output.writer_brief.active_characters
        : next.observedStatus.activeNpcs;
  const nextActiveNpcs = protagonistNameTrimmed
    ? rawNextActiveNpcs.filter((n) => n.trim() !== protagonistNameTrimmed)
    : rawNextActiveNpcs;

  // Fallback synthesis: if Step 1 omitted summary OR copied the previous summary verbatim,
  // derive a Fog-of-War-safe updated summary from public [表] events or writer_brief.scene_goal
  // (NEVER uses [裏] hidden events or hiddenState).
  if (!nextSummary || nextSummary === prevSummary) {
    const publicSummaries = addedEvents
      .filter((e) => e.visibility === 'public' && e.summary.trim().length > 0)
      .map((e) => e.summary.trim());

    if (publicSummaries.length > 0) {
      nextSummary = publicSummaries.slice(-2).join('。').replace(/。。+/g, '。');
    } else if (
      'writer_brief' in output &&
      output.writer_brief?.scene_goal?.trim() &&
      output.writer_brief.scene_goal.trim() !== '現在の状況に沿って自然に物語を進める'
    ) {
      const cleanedGoal = output.writer_brief.scene_goal
        .trim()
        .replace(/(場面を)?描写する。?$/, '')
        .trim();
      if (cleanedGoal && cleanedGoal !== prevSummary) {
        nextSummary = cleanedGoal;
      }
    }
  }

  if (!nextSummary) {
    nextSummary = prevSummary;
  }

  const statusChanged =
    nextLocation !== prevLocation ||
    nextSummary !== prevSummary ||
    osu?.current_location !== undefined ||
    osu?.summary !== undefined ||
    osu?.active_npcs !== undefined;

  if (statusChanged) {
    next.observedStatus = {
      currentLocation: nextLocation,
      summary: nextSummary,
      activeNpcs: nextActiveNpcs,
    };
    delta.observedStatus = structuredClone(next.observedStatus);
  }

  // Ensure any NPC present in activeNpcs is marked met=true and reflects current observedLocation
  if (next.observedStatus.activeNpcs.length > 0) {
    const activeSet = new Set(next.observedStatus.activeNpcs);
    let touchedChar = false;
    for (let i = 0; i < next.characters.length; i++) {
      const ch = next.characters[i];
      if (!activeSet.has(ch.name)) continue;
      const explicitUpdate = (output.character_updates ?? []).find((u) => u.name === ch.name);
      const needsMet = !ch.met;
      const needsLoc =
        !explicitUpdate?.observed_location &&
        Boolean(next.observedStatus.currentLocation) &&
        ch.observedLocation !== next.observedStatus.currentLocation;
      if (needsMet || needsLoc) {
        const updatedChar: Character = {
          ...ch,
          met: true,
          observedLocation: needsLoc ? next.observedStatus.currentLocation : ch.observedLocation,
          lastSeenTurn: turnNumber,
        };
        next.characters[i] = updatedChar;
        const idxInUpserted = upsertedChars.findIndex((u) => u.id === updatedChar.id);
        if (idxInUpserted !== -1) upsertedChars[idxInUpserted] = updatedChar;
        else upsertedChars.push(updatedChar);
        touchedChar = true;
      }
    }
    if (touchedChar) {
      delta.upsertedCharacters = upsertedChars;
    }
  }

  return { nextState: next, delta };
}

/**
 * Applies a single TurnStateDelta to a WorldState (used during rewind reconstruction).
 */
export function applyDeltaToState(state: WorldState, delta: TurnStateDelta): WorldState {
  const next = cloneWorldState(state);

  if (delta.worldTime !== undefined) next.worldTime = delta.worldTime;
  if (delta.observedStatus !== undefined) {
    next.observedStatus = structuredClone(delta.observedStatus);
  }
  if (delta.addedLore) {
    next.worldLore.push(...structuredClone(delta.addedLore));
  }
  if (delta.removedLoreIds) {
    const rm = new Set(delta.removedLoreIds);
    next.worldLore = next.worldLore.filter((l) => !rm.has(l.id));
  }
  if (delta.addedEvents) {
    next.trueEventLog.push(...structuredClone(delta.addedEvents));
  }
  if (delta.archivedEventCount && delta.archivedEventCount > 0) {
    next.trueEventLog.splice(0, delta.archivedEventCount);
  }
  if (delta.archivedSummaryAdded) {
    next.archivedEventSummaries.push(delta.archivedSummaryAdded);
  }
  if (delta.upsertedCausality) {
    for (const c of delta.upsertedCausality) {
      const idx = next.causalityLedger.findIndex((item) => item.id === c.id);
      if (idx !== -1) next.causalityLedger[idx] = structuredClone(c);
      else next.causalityLedger.push(structuredClone(c));
    }
  }
  if (delta.removedCausalityIds) {
    const rm = new Set(delta.removedCausalityIds);
    next.causalityLedger = next.causalityLedger.filter((c) => !rm.has(c.id));
  }
  if (delta.upsertedCharacters) {
    for (const ch of delta.upsertedCharacters) {
      const idx = next.characters.findIndex((item) => item.id === ch.id || item.name === ch.name);
      if (idx !== -1) next.characters[idx] = structuredClone(ch);
      else next.characters.push(structuredClone(ch));
    }
  }
  if (delta.removedCharacterIds) {
    const rm = new Set(delta.removedCharacterIds);
    next.characters = next.characters.filter((c) => !rm.has(c.id));
  }

  return next;
}

/**
 * Reconstructs exact WorldState at a given message index using nearest preceding checkpoint + deltas.
 * Runs in O(CHECKPOINT_INTERVAL) so rewind & branching stay lightweight and instantaneous.
 */
export function reconstructStateAtMessageIndex(story: Story, targetIndex: number): WorldState {
  if (targetIndex < 0 || story.messages.length === 0) {
    return cloneWorldState(story.initialState);
  }

  const clampedIdx = Math.min(targetIndex, story.messages.length - 1);

  // Find nearest checkpoint at or before clampedIdx
  let baseIdx = -1;
  let state: WorldState = cloneWorldState(story.initialState);
  for (let i = clampedIdx; i >= 0; i--) {
    const cp = story.messages[i].checkpoint;
    if (cp) {
      state = cloneWorldState(cp);
      baseIdx = i;
      break;
    }
  }

  // Apply deltas after baseIdx up to clampedIdx
  for (let i = baseIdx + 1; i <= clampedIdx; i++) {
    const d = story.messages[i].stateDelta;
    if (d) {
      state = applyDeltaToState(state, d);
    }
  }

  return state;
}
