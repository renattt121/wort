export type Level = 'B1' | 'B2' | 'C1';
export type Article = 'der' | 'die' | 'das';
export type Auxiliary = 'haben' | 'sein';

export interface BilingualItem {
  de: string;
  ru: string;
}

interface BaseWordEntry {
  id: string;
  lemma: string;
  level: Level;
  translation: string;
  collocations: [BilingualItem, BilingualItem, BilingualItem, BilingualItem] | [BilingualItem, BilingualItem, BilingualItem, BilingualItem, BilingualItem];
  phrases: [BilingualItem, BilingualItem, BilingualItem];
}

export interface NounEntry extends BaseWordEntry {
  pos: 'noun';
  article: Article;
  plural: string | null;
  pluralOnly?: boolean;
}

export interface VerbEntry extends BaseWordEntry {
  pos: 'verb';
  auxiliary: Auxiliary;
  separable: boolean;
}

export interface AdjectiveEntry extends BaseWordEntry {
  pos: 'adjective';
}

export type WordEntry = NounEntry | VerbEntry | AdjectiveEntry;
