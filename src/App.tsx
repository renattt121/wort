import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { WORDS } from './data/words';
import { goNextWord, goPrevWord, loadOrInitDeck, type DeckState } from './lib/deck';
import { WordCard } from './components/WordCard';
import { YouGlishWidget } from './components/YouGlishWidget';
import type { WordEntry } from './types/word';

function detectStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    nav.standalone === true
  );
}

function detectIosSafari(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  const isIos = /iP(ad|hone|od)/i.test(ua);
  const isWebKit = /WebKit/i.test(ua);
  const isOtherBrowser = /CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua);
  return isIos && isWebKit && !isOtherBrowser;
}

export function App() {
  const wordsById = useMemo(() => {
    const map = new Map<string, WordEntry>();
    for (const w of WORDS) {
      map.set(w.id, w);
    }
    return map;
  }, []);

  const [deck, setDeck] = useState<DeckState>(() => loadOrInitDeck(WORDS));
  const deckRef = useRef<DeckState>(deck);
  deckRef.current = deck;

  const [sessionCount, setSessionCount] = useState<number>(1);
  const [direction, setDirection] = useState<'next' | 'prev'>('next');
  const [showSafariHint] = useState<boolean>(
    () => !detectStandalone() && detectIosSafari(),
  );

  const [scrollEl, setScrollEl] = useState<HTMLElement | null>(null);
  const scrollRef = useRef<HTMLElement | null>(null);
  const handleScrollRef = useCallback((node: HTMLElement | null) => {
    scrollRef.current = node;
    setScrollEl(node);
  }, []);

  const currentId = deck.history[deck.historyIndex];
  const currentWord = wordsById.get(currentId) ?? WORDS[0];
  const canGoBack = deck.historyIndex > 0;

  const scrollToTop = useCallback(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
    }
  }, []);

  const handleNext = useCallback(() => {
    const { state, isNewWord } = goNextWord(deckRef.current, WORDS);
    deckRef.current = state;
    setDirection('next');
    setDeck(state);
    if (isNewWord) {
      setSessionCount((c) => c + 1);
    }
    scrollToTop();
  }, [scrollToTop]);

  const handlePrev = useCallback(() => {
    const nextState = goPrevWord(deckRef.current);
    if (nextState === deckRef.current) return;
    deckRef.current = nextState;
    setDirection('prev');
    setDeck(nextState);
    scrollToTop();
  }, [scrollToTop]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;

      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      const isEditable =
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        Boolean(target?.isContentEditable);

      if (event.key === 'ArrowRight') {
        if (isEditable) return;
        event.preventDefault();
        handleNext();
        return;
      }

      if (event.key === 'ArrowLeft') {
        if (isEditable) return;
        event.preventDefault();
        handlePrev();
        return;
      }

      if (event.code === 'Space' || event.key === ' ') {
        if (isEditable || tag === 'BUTTON' || tag === 'A') return;
        event.preventDefault();
        handleNext();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleNext, handlePrev]);

  return (
    <div className="app-shell">
      <header className="masthead">
        <div className="masthead-inner">
          <span className="wordmark">WORT</span>
          <div className="masthead-meta">
            <span className="level-mark" aria-label={`Уровень ${currentWord.level}`}>
              {currentWord.level}
            </span>
            <span
              className="session-counter"
              aria-label={`Слов за сессию: ${sessionCount}`}
            >
              Сессия {sessionCount}
            </span>
          </div>
        </div>
      </header>

      <main ref={handleScrollRef} className="page-scroll">
        <div className="page-column">
          <div className="word-card">
            <WordCard word={currentWord} direction={direction} />
            <YouGlishWidget lemma={currentWord.lemma} scrollContainer={scrollEl} />
          </div>
          {showSafariHint && (
            <p className="safari-hint">
              На iPhone: нажмите «Поделиться» внизу Safari, затем «На экран „Домой“».
            </p>
          )}
        </div>
      </main>

      <nav className="action-dock" aria-label="Навигация по словам">
        <div className="action-dock-inner">
          <button
            type="button"
            className="btn-back"
            onClick={handlePrev}
            disabled={!canGoBack}
          >
            Назад
          </button>
          <button
            type="button"
            className="btn-next"
            onClick={handleNext}
          >
            Следующее слово
          </button>
        </div>
      </nav>
    </div>
  );
}
