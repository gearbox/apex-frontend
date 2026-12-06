import { normalizeBlock } from '$lib/studio/normalize';
import { codePointLength, deriveOneLineTitle } from '$lib/studio/text';
import { CHAT_LIMITS } from './chatLimits';

export function normalizeMessage(raw: string): string {
  return normalizeBlock(raw) ?? '';
}

export function messageLength(raw: string): number {
  return codePointLength(normalizeMessage(raw));
}

export function deriveChatTitle(question: string): string {
  return deriveOneLineTitle(question, CHAT_LIMITS.title);
}
