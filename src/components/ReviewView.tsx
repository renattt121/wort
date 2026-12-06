import { useCallback, useEffect, useState, type KeyboardEvent } from 'react';
import {
  canAllowRemember,
  formatSessionSummaryLine,
  type ReviewRating,
  type ReviewState,
} from '../lib/review';
import type { Article, WordEntry } from '../types/word';

const ARTICLES: readonly Article[] = ['der', 'die', 'das'];

function formatPosHint(word: WordEntry): string {
  if (word.pos === 'noun') return 'существительное';
  if (word.pos === 'verb') return 'глагол';
  return 'прилагательное';
}

interface ReviewViewProps {
  review: ReviewState;
  wordsById: Map<string, WordEntry>;
  onAttemptChange: (
    wordId: string,
    selectedArticle: Article | null,
    hasFlipped: boolean,
  ) => void;
  onRate: (
    word: WordEntry,
    rating: ReviewRating,
    selectedArticle: Article | null,
  ) => void;
}

export function ReviewView({
  review,
  wordsById,
  onAttemptChange,
  onRate,
}: ReviewViewProps) {
  const currentId = review.session.queue[0];
  const currentWord = currentId ? wordsById.get(currentId) : undefined;
  const savedAttempt =
    currentWord && review.session.pendingAttempt?.wordId === currentWord.id
      ? review.session.pendingAttempt
      : null;

  const [isFlipped, setIsFlipped] = useState<boolean>(
    () => savedAttempt?.hasFlipped ?? false,
  );
  const [hasFlipped, setHasFlipped] = useState<boolean>(
    () => savedAttempt?.hasFlipped ?? false,
  );
  const [selectedArticle, setSelectedArticle] = useState<Article | null>(
    () => savedAttempt?.selectedArticle ?? null,
  );
  const [cardSerial, setCardSerial] = useState<number>(0);

  // Sync local card flip/gender state when moving to another word or reloading
  useEffect(() => {
    if (!currentWord) return;
    const pa =
      review.session.pendingAttempt?.wordId === currentWord.id
        ? review.session.pendingAttempt
        : null;
    setIsFlipped(pa?.hasFlipped ?? false);
    setHasFlipped(pa?.hasFlipped ?? false);
    setSelectedArticle(pa?.selectedArticle ?? null);
  }, [currentWord?.id, cardSerial, review.direction]);

  const handleFlip = useCallback(() => {
    if (!currentWord) return;
    const nextFlipped = !isFlipped;
    const nextHasFlipped = hasFlipped || nextFlipped;
    setIsFlipped(nextFlipped);
    setHasFlipped(nextHasFlipped);
    onAttemptChange(currentWord.id, selectedArticle, nextHasFlipped);
  }, [currentWord, isFlipped, hasFlipped, selectedArticle, onAttemptChange]);

  const handleCardKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (event.key === 'Enter' || event.code === 'Space' || event.key === ' ') {
        event.preventDefault();
        handleFlip();
      }
    },
    [handleFlip],
  );

  const handleSelectArticle = useCallback(
    (article: Article) => {
      if (!currentWord || currentWord.pos !== 'noun') return;
      if (selectedArticle !== null || hasFlipped) return;
      setSelectedArticle(article);
      onAttemptChange(currentWord.id, article, hasFlipped);
    },
    [currentWord, selectedArticle, hasFlipped, onAttemptChange],
  );

  const handleRate = useCallback(
    (rating: ReviewRating) => {
      if (!currentWord || !hasFlipped) return;
      onRate(currentWord, rating, selectedArticle);
      setIsFlipped(false);
      setHasFlipped(false);
      setSelectedArticle(null);
      setCardSerial((s) => s + 1);
    },
    [currentWord, hasFlipped, selectedArticle, onRate],
  );

  if (!currentWord) {
    const summaryLine = formatSessionSummaryLine(review, wordsById);
    return (
      <div className="review-stage">
        <div className="word-card review-done-card">
          <p className="review-done-title">Сессия повторения завершена</p>
          <p className="review-done-summary">{summaryLine}</p>
        </div>
      </div>
    );
  }

  const isNoun = currentWord.pos === 'noun';
  const isLongLemma = currentWord.lemma.length >= 16;
  const genderResolved = selectedArticle !== null || hasFlipped;
  const rememberAllowed = canAllowRemember(currentWord, selectedArticle);
  const isWrongGender =
    isNoun && selectedArticle !== null && selectedArticle !== currentWord.article;

  const renderGermanContent = () => (
    <>
      {isNoun && (
        <p
          className={
            genderResolved
              ? `entry-article article-${currentWord.article}`
              : 'entry-article entry-article-masked'
          }
          lang="de"
        >
          {genderResolved ? currentWord.article : '___'}
        </p>
      )}
      <h1
        className={isLongLemma ? 'entry-lemma entry-lemma-long' : 'entry-lemma'}
        lang="de"
      >
        {currentWord.lemma}
      </h1>
    </>
  );

  return (
    <div className="review-stage">
      <div
        key={`${currentWord.id}-${cardSerial}`}
        className="review-scene word-enter-next"
      >
        <div
          role="button"
          tabIndex={0}
          className={isFlipped ? 'review-card is-flipped' : 'review-card'}
          onClick={handleFlip}
          onKeyDown={handleCardKeyDown}
          aria-pressed={isFlipped}
          aria-label="Перевернуть карточку"
        >
          <div className="review-card-inner">
            <div className="review-face review-face-front" aria-hidden={isFlipped}>
              <div className="review-face-body">
                {review.direction === 'de-ru' ? (
                  renderGermanContent()
                ) : (
                  <>
                    <p className="review-pos-hint">{formatPosHint(currentWord)}</p>
                    <p className="review-translation-main">{currentWord.translation}</p>
                  </>
                )}
              </div>
              <span className="review-tap-hint">Нажмите, чтобы перевернуть</span>
            </div>

            <div className="review-face review-face-back" aria-hidden={!isFlipped}>
              <div className="review-face-body">
                {review.direction === 'de-ru' ? (
                  <p className="review-translation-main">{currentWord.translation}</p>
                ) : (
                  renderGermanContent()
                )}
              </div>
              <span className="review-tap-hint">Нажмите, чтобы вернуть</span>
            </div>
          </div>
        </div>
      </div>

      <div className="review-controls">
        {!hasFlipped && isNoun && (
          <div className="gender-block">
            <div className="gender-row" role="group" aria-label="Выберите артикль">
              {ARTICLES.map((art) => {
                const isSelected = selectedArticle === art;
                const isCorrect = selectedArticle !== null && art === currentWord.article;
                const isWrong = isSelected && art !== currentWord.article;

                let btnClass = 'btn-gender';
                if (isCorrect) btnClass += ` btn-gender-correct article-${art}`;
                else if (isWrong) btnClass += ' btn-gender-wrong';

                return (
                  <button
                    key={art}
                    type="button"
                    className={btnClass}
                    onClick={() => handleSelectArticle(art)}
                    disabled={selectedArticle !== null}
                    aria-pressed={isSelected}
                  >
                    {art}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {hasFlipped && (
          <div className="rating-block">
            {isNoun && !rememberAllowed && (
              <p className="review-gender-note">
                {isWrongGender
                  ? `Неверный род (${selectedArticle}, верно ${currentWord.article}) — «Помню» недоступно`
                  : `Род не выбран до переворота (верно ${currentWord.article}) — «Помню» недоступно`}
              </p>
            )}
            <div className="rating-row" role="group" aria-label="Оцените запоминание">
              <button
                type="button"
                className="btn-rating btn-rating-forgot"
                onClick={() => handleRate('forgot')}
              >
                Не помню
              </button>
              <button
                type="button"
                className="btn-rating btn-rating-vague"
                onClick={() => handleRate('vague')}
              >
                Смутно
              </button>
              <button
                type="button"
                className="btn-rating btn-rating-remember"
                onClick={() => handleRate('remember')}
                disabled={!rememberAllowed}
              >
                Помню
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
