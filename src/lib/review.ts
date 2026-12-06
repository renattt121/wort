import { fisherYatesShuffle } from './deck';
import type { Article, WordEntry } from '../types/word';

const STORAGE_KEY = 'wort.srs.v1';
export const MAX_NEW_PER_DAY = 15;
const MAX_INTERVAL_DAYS = 365;
const FORGOT_REINSERT_OFFSET = 3;

export type AppMode = 'dictionary' | 'review';
export type ReviewDirection = 'de-ru' | 'ru-de';
export type ReviewRating = 'forgot' | 'vague' | 'remember';

export interface ReviewCardRecord {
  reps: number;
  intervalDays: number;
  ease: number;
  dueAt: number;
  lastRating: ReviewRating;
  lastReviewedAt: number;
}

export interface DailyNewTracker {
  date: string;
  count: number;
  ids: string[];
}

export interface PendingAttempt {
  wordId: string;
  selectedArticle: Article | null;
  hasFlipped: boolean;
}

export interface ReviewSessionState {
  date: string;
  queue: string[];
  rememberedIds: string[];
  vagueIds: string[];
  forgotIds: string[];
  totalPlanned: number;
  pendingAttempt?: PendingAttempt | null;
}

export interface ReviewState {
  direction: ReviewDirection;
  cards: Record<string, ReviewCardRecord>;
  dailyNew: DailyNewTracker;
  session: ReviewSessionState;
}

export function getLocalDateKey(nowMs: number = Date.now()): string {
  const d = new Date(nowMs);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function startOfLocalDay(nowMs: number = Date.now()): number {
  const d = new Date(nowMs);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0).getTime();
}

export function addLocalDays(nowMs: number, days: number): number {
  const d = new Date(nowMs);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, 0, 0, 0, 0).getTime();
}

export function buildDailyQueue(
  words: readonly WordEntry[],
  cards: Record<string, ReviewCardRecord>,
  dailyNew: DailyNewTracker,
  nowMs: number = Date.now(),
): { queue: string[]; dailyNew: DailyNewTracker } {
  const todayKey = getLocalDateKey(nowMs);
  const normalizedDaily: DailyNewTracker =
    dailyNew.date === todayKey
      ? { date: todayKey, count: dailyNew.count, ids: [...dailyNew.ids] }
      : { date: todayKey, count: 0, ids: [] };

  // 1. Due review words first (already seen and due <= now)
  const dueEntries = words
    .filter((w) => {
      const rec = cards[w.id];
      return Boolean(rec) && rec.dueAt <= nowMs;
    })
    .sort((a, b) => {
      const ra = cards[a.id];
      const rb = cards[b.id];
      if (ra.dueAt !== rb.dueAt) return ra.dueAt - rb.dueAt;
      return ra.intervalDays - rb.intervalDays;
    })
    .map((w) => w.id);

  // 2. Up to MAX_NEW_PER_DAY unseen words
  const remainingNewBudget = Math.max(0, MAX_NEW_PER_DAY - normalizedDaily.count);
  const unseenIds = fisherYatesShuffle(
    words.filter((w) => !cards[w.id]).map((w) => w.id),
  ).slice(0, remainingNewBudget);

  return {
    queue: [...dueEntries, ...unseenIds],
    dailyNew: normalizedDaily,
  };
}

function isValidRating(v: unknown): v is ReviewRating {
  return v === 'forgot' || v === 'vague' || v === 'remember';
}

function isValidArticle(v: unknown): v is Article {
  return v === 'der' || v === 'die' || v === 'das';
}

function isValidRecord(raw: unknown): raw is ReviewCardRecord {
  if (!raw || typeof raw !== 'object') return false;
  const r = raw as Partial<ReviewCardRecord>;
  return (
    typeof r.reps === 'number' &&
    typeof r.intervalDays === 'number' &&
    typeof r.ease === 'number' &&
    typeof r.dueAt === 'number' &&
    typeof r.lastReviewedAt === 'number' &&
    isValidRating(r.lastRating)
  );
}

export function loadOrInitReviewState(
  words: readonly WordEntry[],
  nowMs: number = Date.now(),
): ReviewState {
  const validIds = new Set(words.map((w) => w.id));
  const todayKey = getLocalDateKey(nowMs);

  let direction: ReviewDirection = 'de-ru';
  const cards: Record<string, ReviewCardRecord> = {};
  let dailyNew: DailyNewTracker = { date: todayKey, count: 0, ids: [] };
  let savedSession: ReviewSessionState | null = null;

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<ReviewState>;
      if (parsed.direction === 'de-ru' || parsed.direction === 'ru-de') {
        direction = parsed.direction;
      }
      if (parsed.cards && typeof parsed.cards === 'object') {
        for (const [id, rec] of Object.entries(parsed.cards)) {
          if (validIds.has(id) && isValidRecord(rec)) {
            cards[id] = rec;
          }
        }
      }
      if (
        parsed.dailyNew &&
        parsed.dailyNew.date === todayKey &&
        typeof parsed.dailyNew.count === 'number' &&
        Array.isArray(parsed.dailyNew.ids)
      ) {
        dailyNew = {
          date: todayKey,
          count: parsed.dailyNew.count,
          ids: parsed.dailyNew.ids.filter((id) => validIds.has(id)),
        };
      }
      if (
        parsed.session &&
        parsed.session.date === todayKey &&
        Array.isArray(parsed.session.queue) &&
        Array.isArray(parsed.session.rememberedIds) &&
        Array.isArray(parsed.session.vagueIds) &&
        Array.isArray(parsed.session.forgotIds)
      ) {
        const cleanQueue = parsed.session.queue.filter((id) => validIds.has(id));
        const cleanRem = parsed.session.rememberedIds.filter((id) => validIds.has(id));
        const cleanVague = parsed.session.vagueIds.filter((id) => validIds.has(id));
        const cleanForgot = parsed.session.forgotIds.filter((id) => validIds.has(id));
        const totalPlanned =
          typeof parsed.session.totalPlanned === 'number'
            ? parsed.session.totalPlanned
            : cleanQueue.length + cleanRem.length + cleanVague.length;

        let pendingAttempt: PendingAttempt | null = null;
        const pa = parsed.session.pendingAttempt;
        if (
          pa &&
          typeof pa === 'object' &&
          typeof pa.wordId === 'string' &&
          cleanQueue[0] === pa.wordId &&
          typeof pa.hasFlipped === 'boolean' &&
          (pa.selectedArticle === null || isValidArticle(pa.selectedArticle))
        ) {
          pendingAttempt = {
            wordId: pa.wordId,
            selectedArticle: pa.selectedArticle,
            hasFlipped: pa.hasFlipped,
          };
        }

        savedSession = {
          date: todayKey,
          queue: cleanQueue,
          rememberedIds: cleanRem,
          vagueIds: cleanVague,
          forgotIds: cleanForgot,
          totalPlanned,
          pendingAttempt,
        };
      }
    }
  } catch {
    // Ignore storage read/parse failures
  }

  if (savedSession) {
    const inQueue = new Set(savedSession.queue);
    const newlyDue = words
      .filter((w) => !inQueue.has(w.id) && Boolean(cards[w.id]) && cards[w.id].dueAt <= nowMs)
      .map((w) => w.id);

    const state: ReviewState = {
      direction,
      cards,
      dailyNew,
      session:
        newlyDue.length > 0
          ? {
              ...savedSession,
              queue: [...newlyDue, ...savedSession.queue],
              totalPlanned: savedSession.totalPlanned + newlyDue.length,
              pendingAttempt: null,
            }
          : savedSession,
    };
    saveReviewState(state);
    return state;
  }

  const built = buildDailyQueue(words, cards, dailyNew, nowMs);
  const fresh: ReviewState = {
    direction,
    cards,
    dailyNew: built.dailyNew,
    session: {
      date: todayKey,
      queue: built.queue,
      rememberedIds: [],
      vagueIds: [],
      forgotIds: [],
      totalPlanned: built.queue.length,
      pendingAttempt: null,
    },
  };
  saveReviewState(fresh);
  return fresh;
}

export function saveReviewState(state: ReviewState): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore quota / private mode failures
  }
}

export function setReviewDirection(
  state: ReviewState,
  direction: ReviewDirection,
): ReviewState {
  if (state.direction === direction) return state;
  const next: ReviewState = {
    ...state,
    direction,
    session: {
      ...state.session,
      pendingAttempt: null,
    },
  };
  saveReviewState(next);
  return next;
}

export function updatePendingAttempt(
  state: ReviewState,
  pendingAttempt: PendingAttempt | null,
): ReviewState {
  const next: ReviewState = {
    ...state,
    session: {
      ...state.session,
      pendingAttempt,
    },
  };
  saveReviewState(next);
  return next;
}

export function canAllowRemember(
  word: WordEntry,
  selectedArticle: Article | null,
): boolean {
  if (word.pos !== 'noun') return true;
  return selectedArticle === word.article;
}

export function computeNextRecord(
  prev: ReviewCardRecord | undefined,
  rating: ReviewRating,
  nowMs: number = Date.now(),
): ReviewCardRecord {
  const prevEase = prev?.ease ?? 2.3;
  const prevReps = prev?.reps ?? 0;
  const prevInterval = prev?.intervalDays ?? 0;

  if (rating === 'forgot') {
    return {
      reps: 0,
      intervalDays: 0,
      ease: Math.max(1.3, Number((prevEase - 0.2).toFixed(2))),
      dueAt: nowMs,
      lastRating: 'forgot',
      lastReviewedAt: nowMs,
    };
  }

  if (rating === 'vague') {
    return {
      reps: prevReps,
      intervalDays: 1,
      ease: Math.max(1.4, Number((prevEase - 0.08).toFixed(2))),
      dueAt: addLocalDays(nowMs, 1),
      lastRating: 'vague',
      lastReviewedAt: nowMs,
    };
  }

  let nextInterval: number;
  if (prevReps === 0) {
    nextInterval = 3;
  } else if (prevReps === 1) {
    nextInterval = 7;
  } else {
    nextInterval = Math.min(
      MAX_INTERVAL_DAYS,
      Math.max(prevInterval + 2, Math.round(prevInterval * prevEase)),
    );
  }

  return {
    reps: prevReps + 1,
    intervalDays: nextInterval,
    ease: Math.min(2.8, Number((prevEase + 0.1).toFixed(2))),
    dueAt: addLocalDays(nowMs, nextInterval),
    lastRating: 'remember',
    lastReviewedAt: nowMs,
  };
}

export function rateReviewCard(
  state: ReviewState,
  word: WordEntry,
  rating: ReviewRating,
  selectedArticle: Article | null,
  nowMs: number = Date.now(),
): ReviewState {
  const effectiveRating: ReviewRating =
    rating === 'remember' && !canAllowRemember(word, selectedArticle)
      ? 'vague'
      : rating;

  const todayKey = getLocalDateKey(nowMs);
  const wasNew = !state.cards[word.id];
  const nextRecord = computeNextRecord(state.cards[word.id], effectiveRating, nowMs);

  const nextCards: Record<string, ReviewCardRecord> = {
    ...state.cards,
    [word.id]: nextRecord,
  };

  let nextDailyNew: DailyNewTracker =
    state.dailyNew.date === todayKey
      ? { ...state.dailyNew, ids: [...state.dailyNew.ids] }
      : { date: todayKey, count: 0, ids: [] };

  if (wasNew && !nextDailyNew.ids.includes(word.id)) {
    nextDailyNew = {
      date: todayKey,
      count: nextDailyNew.count + 1,
      ids: [...nextDailyNew.ids, word.id],
    };
  }

  const remainingQueue = state.session.queue.filter((id, idx) =>
    idx === 0 && id === word.id ? false : id !== word.id,
  );

  let nextQueue = remainingQueue;
  const rememberedSet = new Set(state.session.rememberedIds);
  const vagueSet = new Set(state.session.vagueIds);
  const forgotSet = new Set(state.session.forgotIds);

  if (effectiveRating === 'forgot') {
    forgotSet.add(word.id);
    rememberedSet.delete(word.id);
    vagueSet.delete(word.id);
    const insertAt = Math.min(FORGOT_REINSERT_OFFSET, remainingQueue.length);
    nextQueue = [
      ...remainingQueue.slice(0, insertAt),
      word.id,
      ...remainingQueue.slice(insertAt),
    ];
  } else if (effectiveRating === 'vague') {
    vagueSet.add(word.id);
    rememberedSet.delete(word.id);
  } else {
    rememberedSet.add(word.id);
    vagueSet.delete(word.id);
  }

  const nextState: ReviewState = {
    ...state,
    cards: nextCards,
    dailyNew: nextDailyNew,
    session: {
      date: todayKey,
      queue: nextQueue,
      rememberedIds: [...rememberedSet],
      vagueIds: [...vagueSet],
      forgotIds: [...forgotSet],
      totalPlanned: state.session.totalPlanned,
      pendingAttempt: null,
    },
  };

  saveReviewState(nextState);
  return nextState;
}

function pluralizeWordsRu(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return 'слово';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'слова';
  return 'слов';
}

function pluralizeDaysRu(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return 'день';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'дня';
  return 'дней';
}

export function formatSessionSummaryLine(
  state: ReviewState,
  wordsById: Map<string, WordEntry>,
  nowMs: number = Date.now(),
): string {
  const rememberedCount = state.session.rememberedIds.length;
  const todayStart = startOfLocalDay(nowMs);
  const tomorrowStart = addLocalDays(nowMs, 1);
  const dayAfterTomorrow = addLocalDays(nowMs, 2);

  const upcoming = Object.entries(state.cards)
    .filter(([, rec]) => rec.dueAt >= tomorrowStart)
    .sort((a, b) => a[1].dueAt - b[1].dueAt);

  const tomorrowWords = upcoming
    .filter(([, rec]) => rec.dueAt < dayAfterTomorrow)
    .map(([id]) => wordsById.get(id)?.lemma)
    .filter((lemma): lemma is string => Boolean(lemma));

  const rememberedPart = `Помнил ${rememberedCount} ${pluralizeWordsRu(rememberedCount)}`;

  if (tomorrowWords.length > 0) {
    const shown = tomorrowWords.slice(0, 3).join(', ');
    const extra = tomorrowWords.length > 3 ? ` и ещё ${tomorrowWords.length - 3}` : '';
    const verb = tomorrowWords.length === 1 ? 'вернётся' : 'вернутся';
    return `${rememberedPart}; завтра ${verb} ${shown}${extra}.`;
  }

  if (upcoming.length > 0) {
    const earliestDue = upcoming[0][1].dueAt;
    const daysUntil = Math.max(1, Math.round((earliestDue - todayStart) / 86_400_000));
    const soonLemmas = upcoming
      .filter(([, rec]) => rec.dueAt === earliestDue)
      .slice(0, 3)
      .map(([id]) => wordsById.get(id)?.lemma)
      .filter((lemma): lemma is string => Boolean(lemma));

    const whenLabel =
      daysUntil === 1 ? 'завтра' : `через ${daysUntil} ${pluralizeDaysRu(daysUntil)}`;
    if (soonLemmas.length > 0) {
      const verb = soonLemmas.length === 1 ? 'вернётся' : 'вернутся';
      return `${rememberedPart}; ${whenLabel} ${verb} ${soonLemmas.join(', ')}.`;
    }
  }

  return `${rememberedPart}; на сегодня повторений больше нет.`;
}
