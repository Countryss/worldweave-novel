import { jsonrepair } from 'jsonrepair';
import type { ZodType, ZodTypeDef } from 'zod';

export interface ParsedJsonResult<T> {
  data: T;
  extractedThought: string;
  repaired: boolean;
}

/**
 * Extracts <thought>...</thought> or <think>...</think> blocks emitted by reasoning models.
 */
export function extractThoughtBlocks(raw: string): { thought: string; cleaned: string } {
  const thoughts: string[] = [];
  const cleaned = raw
    .replace(/<(thought|think|reasoning)>([\s\S]*?)<\/\1>/gi, (_, _tag, body: string) => {
      const trimmed = body.trim();
      if (trimmed) thoughts.push(trimmed);
      return '';
    })
    .replace(/<\|thought\|>([\s\S]*?)<\|(?:\/|end_)?thought\|>/gi, (_, body: string) => {
      const trimmed = body.trim();
      if (trimmed) thoughts.push(trimmed);
      return '';
    })
    .trim();

  return {
    thought: thoughts.join('\n\n'),
    cleaned,
  };
}

/**
 * Extracts balanced top-level { ... } substrings while respecting JSON string literals.
 */
function extractBalancedObjectCandidates(text: string): string[] {
  const results: string[] = [];
  let depth = 0;
  let start = -1;
  let inString = false;
  let escaped = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      if (depth === 0) start = i;
      depth++;
    } else if (ch === '}' && depth > 0) {
      depth--;
      if (depth === 0 && start !== -1) {
        results.push(text.slice(start, i + 1).trim());
        start = -1;
      }
    }
  }

  return results;
}

/**
 * Collects prioritized JSON object candidates from an LLM response.
 */
function collectJsonCandidates(text: string): string[] {
  const candidates: string[] = [];
  const seen = new Set<string>();
  const add = (s: string) => {
    const t = s.trim();
    if (t && !seen.has(t)) {
      seen.add(t);
      candidates.push(t);
    }
  };

  // 1. Markdown code fences (prefer last fence if model emitted multiple)
  const fenceRegex = /```(?:json)?\s*([\s\S]*?)```/gi;
  const fenced: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = fenceRegex.exec(text)) !== null) {
    if (match[1]) fenced.push(match[1].trim());
  }
  for (let i = fenced.length - 1; i >= 0; i--) {
    add(fenced[i]);
  }

  // 2. Balanced top-level { ... } blocks (prefer last block in case thought text leaked earlier)
  const balanced = extractBalancedObjectCandidates(text);
  for (let i = balanced.length - 1; i >= 0; i--) {
    add(balanced[i]);
  }

  // 3. Outermost { ... } fallback (useful for truncated JSON that jsonrepair can close)
  const firstBrace = text.indexOf('{');
  const lastBrace = text.lastIndexOf('}');
  if (firstBrace !== -1) {
    if (lastBrace > firstBrace) {
      add(text.slice(firstBrace, lastBrace + 1));
    } else {
      add(text.slice(firstBrace));
    }
  }

  add(text);
  return candidates;
}

/**
 * Multi-stage resilient JSON parsing & Zod validation pipeline for Step 1 GM outputs.
 */
export function parseAndValidateJson<T>(
  rawResponse: string,
  schema: ZodType<T, ZodTypeDef, unknown>
): ParsedJsonResult<T> {
  const { thought, cleaned } = extractThoughtBlocks(rawResponse);
  const candidates = collectJsonCandidates(cleaned);

  if (candidates.length === 0) {
    throw new Error('AIの応答からJSONブロックを検出できませんでした。');
  }

  let lastError: Error | null = null;

  for (const candidate of candidates) {
    let parsedObj: unknown;
    let repaired = false;

    try {
      parsedObj = JSON.parse(candidate);
    } catch {
      try {
        const repairedText = jsonrepair(candidate);
        parsedObj = JSON.parse(repairedText);
        repaired = true;
      } catch (repairErr) {
        lastError = new Error(
          `JSONの修復に失敗しました: ${repairErr instanceof Error ? repairErr.message : String(repairErr)}`
        );
        continue;
      }
    }

    const result = schema.safeParse(parsedObj);
    if (result.success) {
      return {
        data: result.data,
        extractedThought: thought,
        repaired,
      };
    }

    const issues = result.error.issues
      .slice(0, 4)
      .map((i) => `${i.path.join('.')}: ${i.message}`)
      .join('; ');
    lastError = new Error(`JSONスキーマ検証エラー: ${issues}`);
  }

  throw lastError ?? new Error('AIの応答から有効なJSONを解析できませんでした。');
}
