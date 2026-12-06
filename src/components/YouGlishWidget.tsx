import { useEffect, useRef, useState } from 'react';

interface YGWidgetOptions {
  width?: number;
  height?: number;
  autoStart?: number;
  components?: number;
  backgroundColor?: string;
  linkColor?: string;
  titleColor?: string;
  captionColor?: string;
  markerColor?: string;
  queryColor?: string;
  panelsBackgroundColor?: string;
  textColor?: string;
  keywordColor?: string;
  captionSize?: number;
  restrictionMode?: number;
  videoQuality?: string;
  events?: {
    onFetchDone?: (event: { query: string; lang: string; totalResult: number }) => void;
    onVideoChange?: (event: { video: string; trackNumber: number }) => void;
    onCaptionConsumed?: () => void;
    onPlayerReady?: () => void;
    onError?: (event: { code?: number }) => void;
  };
}

interface YGWidgetInstance {
  fetch: (query: string, lang: string, accent?: string) => void;
  pause?: () => void;
  play?: () => void;
  replay?: () => void;
  close?: () => void;
}

interface YGNamespace {
  Widget: new (id: string, options: YGWidgetOptions) => YGWidgetInstance;
}

declare global {
  interface Window {
    YG?: YGNamespace;
    onYouglishAPIReady?: () => void;
  }
}

const YOUGLISH_SCRIPT_SRC = 'https://youglish.com/public/emb/widget.js';
const WIDGET_NODE_ID = 'wort-youglish-player';
// Components bitmask from https://youglish.com/api/doc/js-api:
// Caption (8) + Control Buttons (64) = 72. Search box (1) intentionally excluded.
const WIDGET_COMPONENTS = 8 + 64;

type WidgetStatus = 'offline' | 'loading' | 'ready' | 'empty' | 'error';

let apiLoadPromise: Promise<YGNamespace> | null = null;

function loadYouGlishApi(): Promise<YGNamespace> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('No window'));
  }
  if (window.YG && typeof window.YG.Widget === 'function') {
    return Promise.resolve(window.YG);
  }
  if (apiLoadPromise) {
    return apiLoadPromise;
  }

  apiLoadPromise = new Promise<YGNamespace>((resolve, reject) => {
    let settled = false;

    const timeoutId = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        apiLoadPromise = null;
        reject(new Error('YouGlish script timeout'));
      }
    }, 10000);

    const prevCallback = window.onYouglishAPIReady;
    window.onYouglishAPIReady = () => {
      if (typeof prevCallback === 'function') {
        prevCallback();
      }
      if (!settled && window.YG && typeof window.YG.Widget === 'function') {
        settled = true;
        window.clearTimeout(timeoutId);
        resolve(window.YG);
      }
    };

    const existingScript = document.querySelector<HTMLScriptElement>(
      `script[src="${YOUGLISH_SCRIPT_SRC}"]`,
    );

    if (!existingScript) {
      const script = document.createElement('script');
      script.src = YOUGLISH_SCRIPT_SRC;
      script.async = true;
      script.charset = 'utf-8';
      script.onerror = () => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timeoutId);
          apiLoadPromise = null;
          reject(new Error('YouGlish script failed to load'));
        }
      };
      document.head.appendChild(script);
    }
  });

  return apiLoadPromise;
}

interface YouGlishWidgetProps {
  lemma: string;
}

export function YouGlishWidget({ lemma }: YouGlishWidgetProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const widgetRef = useRef<YGWidgetInstance | null>(null);
  const mountedRef = useRef<boolean>(true);
  const activeLemmaRef = useRef<string>(lemma);

  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine,
  );
  const [status, setStatus] = useState<WidgetStatus>(() =>
    typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'loading',
  );
  const [totalResults, setTotalResults] = useState<number | null>(null);

  activeLemmaRef.current = lemma;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      setStatus('loading');
    };
    const handleOffline = () => {
      setIsOnline(false);
      setStatus('offline');
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    if (!isOnline) {
      setStatus('offline');
      return;
    }

    let stale = false;
    setStatus('loading');
    setTotalResults(null);

    const initAndFetch = async () => {
      try {
        const YG = await loadYouGlishApi();
        if (stale || !mountedRef.current) return;

        if (!widgetRef.current) {
          const host = hostRef.current;
          if (!host) return;
          // YouGlish replaces the target node via outerHTML, so isolate it inside hostRef.
          host.innerHTML = '';
          const mountNode = document.createElement('div');
          mountNode.id = WIDGET_NODE_ID;
          host.appendChild(mountNode);

          widgetRef.current = new YG.Widget(WIDGET_NODE_ID, {
            components: WIDGET_COMPONENTS,
            autoStart: 1,
            backgroundColor: '#EFECE4',
            panelsBackgroundColor: '#E6E2D8',
            textColor: '#5B5850',
            titleColor: '#5B5850',
            captionColor: '#121210',
            keywordColor: '#121210',
            markerColor: '#DFD9C9',
            linkColor: '#234B6E',
            captionSize: 22,
            videoQuality: 'default',
            events: {
              onFetchDone: (event) => {
                if (!mountedRef.current) return;
                setTotalResults(event.totalResult);
                setStatus(event.totalResult === 0 ? 'empty' : 'ready');
              },
              onPlayerReady: () => {
                if (!mountedRef.current) return;
                setStatus((prev) => (prev === 'empty' || prev === 'offline' ? prev : 'ready'));
              },
              onError: () => {
                if (!mountedRef.current) return;
                setStatus('error');
              },
            },
          });
        }

        // Fetch lemma without article in German
        widgetRef.current.fetch(activeLemmaRef.current, 'german');
      } catch {
        if (!stale && mountedRef.current) {
          setStatus('error');
        }
      }
    };

    void initAndFetch();

    return () => {
      stale = true;
    };
  }, [lemma, isOnline]);

  // Ensure injected YouGlish iframe carries playsinline and accessible title
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const patchIframe = () => {
      const iframe = host.querySelector<HTMLIFrameElement>('iframe');
      if (iframe) {
        iframe.setAttribute('playsinline', '1');
        iframe.setAttribute('allow', 'autoplay; fullscreen; encrypted-media; picture-in-picture');
        iframe.setAttribute('title', `Произношение слова ${activeLemmaRef.current} на YouGlish`);
      }
    };

    patchIframe();
    const observer = new MutationObserver(patchIframe);
    observer.observe(host, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [lemma]);

  const youglishUrl = `https://youglish.com/pronounce/${encodeURIComponent(lemma)}/german`;
  const hideMount = status === 'offline' || status === 'empty' || status === 'error';

  return (
    <section className="word-section" aria-labelledby="section-pronunciation">
      <div className="section-head">
        <h2 id="section-pronunciation" className="section-title">
          Произношение
        </h2>
        <a
          className="external-link"
          href={youglishUrl}
          target="_blank"
          rel="noopener noreferrer"
        >
          Открыть на YouGlish
        </a>
      </div>

      <div className="yg-stage">
        <div
          ref={hostRef}
          className={hideMount ? 'yg-mount yg-mount-hidden' : 'yg-mount'}
        />

        {status === 'offline' && (
          <div className="yg-fallback" role="status">
            <p className="yg-fallback-text">
              Для произношения нужен интернет. Карточки и колода работают офлайн.
            </p>
          </div>
        )}

        {status === 'loading' && (
          <p className="yg-status-note" aria-live="polite">
            Загружаем живой пример для «{lemma}»…
          </p>
        )}

        {status === 'empty' && (
          <div className="yg-fallback" role="status">
            <p className="yg-fallback-text">
              Ролики для «{lemma}» на YouGlish сейчас не найдены.
            </p>
          </div>
        )}

        {status === 'error' && (
          <div className="yg-fallback" role="status">
            <p className="yg-fallback-text">
              Не удалось загрузить плеер YouGlish. Слово можно послушать по ссылке выше.
            </p>
          </div>
        )}

        {status === 'ready' && totalResults !== null && totalResults > 0 && (
          <p className="yg-hint">
            Если звук не начался сам, нажмите воспроизведение в плеере.
          </p>
        )}
      </div>
    </section>
  );
}
