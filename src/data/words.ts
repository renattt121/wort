import { NOUNS_A } from './nounsA';
import { NOUNS_B } from './nounsB';
import { NOUNS_C } from './nounsC';
import { VERBS } from './verbs';
import { ADJECTIVES } from './adjectives';
import type { WordEntry } from '../types/word';

export const WORDS: readonly WordEntry[] = [
  ...NOUNS_A,
  ...NOUNS_B,
  ...NOUNS_C,
  ...VERBS,
  ...ADJECTIVES,
];
