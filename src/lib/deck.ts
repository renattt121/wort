import type { WordEntry } from '../types/word';

const STORAGE_KEY = 'wort.deck.v1';
const NO_REPEAT_RECENT = 40;
const RESHUFFLE_AVOID_RECENT = 12;
const MAX_HISTORY = 500;

export interface DeckState {
  order: string[];
  cursor: number;
  history: string[];
  historyIndex: number;
}

export function fisherYatesShuffle<T>(items: readonly T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Shuffles all word IDs using Fisher-Yates while guaranteeing that none of the
 * first `avoidPrefixCount` items appear in `recentIds`.
 * Because we keep `avoidCount = max(40, 12)` when deck size allows, a reshuffle
 * satisfies both the 12-word reshuffle rule and the 40-word sliding window rule.
 */
export function buildReshuffledOrder(
  allIds: readonly string[],
  recentIds: readonly string[],
): string[] {
  const avoidWindow = Math.min(
    Math.max(NO_REPEAT_RECENT, RESHUFFLE_AVOID_RECENT),
    Math.max(0, allIds.length - 1),
  );
  const recentSet = new Set(recentIds.slice(-avoidWindow));

  const fresh = fisherYatesShuffle(allIds.filter((id) => !recentSet.has(id)));
  const recent = allIds.filter((id) => recentSet.has(id));

  const safePrefixSize = Math.min(avoidWindow, fresh.length);
  const safePrefix = fresh.slice(0, safePrefixSize);
  const tail = fisherYatesShuffle([...fresh.slice(safePrefixSize), ...recent]);

  return [...safePrefix, ...tail];
}

function isValidDeckState(raw: unknown, validIds: Set<string>): raw is DeckState {
  if (!raw || typeof raw !== 'object') return false;
  const s = raw as Partial<DeckState>;
  if (!Array.isArray(s.order) || !Array.isArray(s.history)) return false;
  if (typeof s.cursor !== 'number' || typeof s.historyIndex !== 'number') return false;
  if (s.order.length === 0 || s.history.length === 0) return false;
  if (s.cursor < 0 || s.cursor > s.order.length) return false;
  if (s.historyIndex < 0 || s.historyIndex >= s.history.length) return false;
  if (!s.order.every((id) => typeof id === 'string' && validIds.has(id))) return false;
  if (!s.history.every((id) => typeof id === 'string' && validIds.has(id))) return false;
  return true;
}

export function createInitialDeck(words: readonly WordEntry[]): DeckState {
  const allIds = words.map((w) => w.id);
  const order = fisherYatesShuffle(allIds);
  return {
    order,
    cursor: 1,
    history: [order[0]],
    historyIndex: 0,
  };
}

export function loadOrInitDeck(words: readonly WordEntry[]): DeckState {
  const validIds = new Set(words.map((w) => w.id));
  try {
    const serialized = window.localStorage.getItem(STORAGE_KEY);
    if (serialized) {
      const parsed: unknown = JSON.parse(serialized);
      if (isValidDeckState(parsed, validIds)) {
        // Ensure any newly added dictionary words are included cleanly on next reshuffle
        return parsed;
      }
    }
  } catch {
    // Ignore storage read/parse errors and initialize a fresh deck
  }

  const fresh = createInitialDeck(words);
  saveDeck(fresh);
  return fresh;
}

export function saveDeck(state: DeckState): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore quota / private mode storage failures
  }
}

export interface AdvanceResult {
  state: DeckState;
  isNewWord: boolean;
}

export function goNextWord(
  state: DeckState,
  words: readonly WordEntry[],
): AdvanceResult {
  // If user stepped back into history, walk forward through already-shown words
  if (state.historyIndex < state.history.length - 1) {
    const nextState: DeckState = {
      ...state,
      historyIndex: state.historyIndex + 1,
    };
    saveDeck(nextState);
    return { state: nextState, isNewWord: false };
  }

  const allIds = words.map((w) => w.id);
  const recentWindow = Math.min(NO_REPEAT_RECENT, Math.max(0, allIds.length - 1));
  const recentSet = new Set(state.history.slice(-recentWindow));

  let order = [...state.order];
  let cursor = state.cursor;

  // Find next valid ID in the remaining order that isn't in the last 40 shown
  let pickedIndex = -1;
  for (let i = cursor; i < order.length; i += 1) {
    if (!recentSet.has(order[i])) {
      pickedIndex = i;
      break;
    }
  }

  if (pickedIndex === -1) {
    // Deck exhausted (or only recent words remain): reshuffle avoiding recent words
    order = buildReshuffledOrder(allIds, state.history);
    cursor = 0;
    pickedIndex = 0;
  } else if (pickedIndex !== cursor) {
    // Swap the skipped recent word forward so it stays in the pass without blocking
    [order[cursor], order[pickedIndex]] = [order[pickedIndex], order[cursor]];
    pickedIndex = cursor;
  }

  const nextId = order[pickedIndex];
  const nextCursor = cursor + 1;

  let nextHistory = [...state.history, nextId];
  if (nextHistory.length > MAX_HISTORY) {
    nextHistory = nextHistory.slice(nextHistory.length - MAX_HISTORY);
  }

  const nextState: DeckState = {
    order,
    cursor: nextCursor,
    history: nextHistory,
    historyIndex: nextHistory.length - 1,
  };
  saveDeck(nextState);
  return { state: nextState, isNewWord: true };
}

export function goPrevWord(state: DeckState): DeckState {
  if (state.historyIndex <= 0) return state;
  const nextState: DeckState = {
    ...state,
    historyIndex: state.historyIndex - 1,
  };
  saveDeck(nextState);
  return nextState;
}
