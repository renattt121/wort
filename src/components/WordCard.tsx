import type { WordEntry } from '../types/word';

interface WordCardProps {
  word: WordEntry;
  direction: 'next' | 'prev';
}

function formatMeta(word: WordEntry): string {
  if (word.pos === 'noun') {
    if (word.pluralOnly) {
      return 'существительное, только мн. ч.';
    }
    if (word.plural === null) {
      return 'существительное, только ед. ч.';
    }
    return `существительное, мн. ч. die ${word.plural}`;
  }

  if (word.pos === 'verb') {
    const parts = ['глагол', word.auxiliary];
    if (word.separable) {
      parts.push('отделяемый');
    }
    return parts.join(', ');
  }

  return 'прилагательное';
}

export function WordCard({ word, direction }: WordCardProps) {
  const isLongLemma = word.lemma.length >= 16;

  return (
    <article
      key={word.id}
      className={`word-entry word-enter-${direction}`}
      aria-live="polite"
    >
      <header className="entry-head">
        {word.pos === 'noun' && (
          <p className={`entry-article article-${word.article}`} lang="de">
            {word.article}
          </p>
        )}
        <h1
          className={isLongLemma ? 'entry-lemma entry-lemma-long' : 'entry-lemma'}
          lang="de"
        >
          {word.lemma}
        </h1>
        <p className="entry-meta">{formatMeta(word)}</p>
        <p className="entry-translation">{word.translation}</p>
      </header>

      <section className="word-section" aria-labelledby="section-collocations">
        <h2 id="section-collocations" className="section-title">
          Сочетания
        </h2>
        <ul className="pair-list">
          {word.collocations.map((item) => (
            <li key={item.de} className="pair-item">
              <span className="pair-de" lang="de">
                {item.de}
              </span>
              <span className="pair-ru">{item.ru}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="word-section" aria-labelledby="section-phrases">
        <h2 id="section-phrases" className="section-title">
          Как говорят
        </h2>
        <ul className="pair-list pair-list-phrases">
          {word.phrases.map((item) => (
            <li key={item.de} className="pair-item">
              <span className="pair-de" lang="de">
                {item.de}
              </span>
              <span className="pair-ru">{item.ru}</span>
            </li>
          ))}
        </ul>
      </section>
    </article>
  );
}
