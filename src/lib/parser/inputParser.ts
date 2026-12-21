import type { ParsedSegment } from '../../types/story';

export interface ParsedUserInput {
  raw: string;
  segments: ParsedSegment[];
  dialogues: string[];
  actions: string[];
  metaDirectives: string[];
  /** True when user submitted empty text ("Continue writing") */
  isContinue: boolean;
  /** True when input contains ONLY meta directives (#...#) */
  isMetaOnly: boolean;
  /** True when input mixes normal story input and meta directives */
  hasMetaDirectives: boolean;
  /** Formatted text for Step 1 prompt */
  formattedForGm: string;
}

/**
 * Tokenizes user input into dialogue (「...」), action (*...*), and meta (#...#).
 * Characters inside 「...」 are never misparsed as action/meta markers.
 */
export function parseUserInput(
  rawInput: string,
  defaultPlainTextType: 'action' | 'dialogue' = 'action'
): ParsedUserInput {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return {
      raw: '',
      segments: [],
      dialogues: [],
      actions: [],
      metaDirectives: [],
      isContinue: true,
      isMetaOnly: false,
      hasMetaDirectives: false,
      formattedForGm: '【続きを書く指示】ユーザーは新たな行動を入力せず、状況の自然な進行を求めている。',
    };
  }

  const segments: ParsedSegment[] = [];
  let i = 0;
  let plainBuffer = '';

  const flushPlain = () => {
    const text = plainBuffer.trim();
    if (text) {
      segments.push({ type: defaultPlainTextType, content: text });
    }
    plainBuffer = '';
  };

  while (i < trimmed.length) {
    const ch = trimmed[i];

    // Dialogue: 「...」
    if (ch === '「') {
      const closeIdx = trimmed.indexOf('」', i + 1);
      if (closeIdx !== -1) {
        flushPlain();
        const inner = trimmed.slice(i + 1, closeIdx).trim();
        if (inner) {
          segments.push({ type: 'dialogue', content: inner });
        }
        i = closeIdx + 1;
        continue;
      }
    }

    // Action: *...*
    if (ch === '*') {
      const closeIdx = trimmed.indexOf('*', i + 1);
      if (closeIdx !== -1 && closeIdx > i + 1) {
        flushPlain();
        const inner = trimmed.slice(i + 1, closeIdx).trim();
        if (inner) {
          segments.push({ type: 'action', content: inner });
        }
        i = closeIdx + 1;
        continue;
      }
    }

    // Meta directive: #...#
    if (ch === '#') {
      const closeIdx = trimmed.indexOf('#', i + 1);
      if (closeIdx !== -1 && closeIdx > i + 1) {
        flushPlain();
        const inner = trimmed.slice(i + 1, closeIdx).trim();
        if (inner) {
          segments.push({ type: 'meta', content: inner });
        }
        i = closeIdx + 1;
        continue;
      }
    }

    plainBuffer += ch;
    i += 1;
  }

  flushPlain();

  const dialogues = segments.filter((s) => s.type === 'dialogue').map((s) => s.content);
  const actions = segments.filter((s) => s.type === 'action').map((s) => s.content);
  const metaDirectives = segments.filter((s) => s.type === 'meta').map((s) => s.content);

  const hasStoryInput = dialogues.length > 0 || actions.length > 0;
  const isMetaOnly = metaDirectives.length > 0 && !hasStoryInput;
  const hasMetaDirectives = metaDirectives.length > 0;

  const lines: string[] = [];
  for (const seg of segments) {
    if (seg.type === 'dialogue') {
      lines.push(`【ユーザーのセリフ】「${seg.content}」`);
    } else if (seg.type === 'action') {
      lines.push(`【行動・出来事描写】${seg.content}`);
    } else if (seg.type === 'meta') {
      lines.push(`【GMへのメタ指示（小説本文には出さないこと）】${seg.content}`);
    }
  }

  return {
    raw: trimmed,
    segments,
    dialogues,
    actions,
    metaDirectives,
    isContinue: false,
    isMetaOnly,
    hasMetaDirectives,
    formattedForGm: lines.join('\n'),
  };
}
