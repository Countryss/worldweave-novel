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
    .trim();

  return {
    thought: thoughts.join('\n\n'),
    cleaned,
  };
}

/**
 * Extracts the most likely JSON object string from an LLM response.
 */
function extractJsonCandidate(text: string): string {
  // 1. Check markdown code fences first
  const fenceMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch && fenceMatch[1]) {
    return fenceMatch[1].trim();
  }

  // 2. Fallback to outermost { ... }
  const firstBrace = text.indexOf('{');
  const lastBrace = text.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
    return text.slice(firstBrace, lastBrace + 1).trim();
  }

  return text.trim();
}

/**
 * Multi-stage resilient JSON parsing & Zod validation pipeline for Step 1 GM outputs.
 */
export function parseAndValidateJson<T>(
  rawResponse: string,
  schema: ZodType<T, ZodTypeDef, unknown>
): ParsedJsonResult<T> {
  const { thought, cleaned } = extractThoughtBlocks(rawResponse);
  const candidate = extractJsonCandidate(cleaned);

  if (!candidate) {
    throw new Error('AIの応答からJSONブロックを検出できませんでした。');
  }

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
      throw new Error(
        `JSONの修復に失敗しました: ${repairErr instanceof Error ? repairErr.message : String(repairErr)}`
      );
    }
  }

  const result = schema.safeParse(parsedObj);
  if (!result.success) {
    const issues = result.error.issues
      .slice(0, 4)
      .map((i) => `${i.path.join('.')}: ${i.message}`)
      .join('; ');
    throw new Error(`JSONスキーマ検証エラー: ${issues}`);
  }

  return {
    data: result.data,
    extractedThought: thought,
    repaired,
  };
}
