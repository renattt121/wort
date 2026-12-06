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
    onPlayerStateChange?: (event: { state: number }) => void;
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
// Caption (8) + Control Buttons (64) = 72. Search box (1) intentionally excluded.
const WIDGET_COMPONENTS = 8 + 64;
const LOAD_MARGIN_PX = 36;
const FAR_PAUSE_MARGIN_PX = 220;

type WidgetStatus = 'idle' | 'offline' | 'loading' | 'ready' | 'empty' | 'error';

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

function isElementInZone(
  el: HTMLElement | null,
  root: HTMLElement | null,
  marginPx: number,
): boolean {
  if (!el) return false;
  const rect = el.getBoundingClientRect();
  const rootTop = root ? root.getBoundingClientRect().top : 0;
  const rootBottom = root ? root.getBoundingClientRect().bottom : window.innerHeight;
  return rect.top <= rootBottom + marginPx && rect.bottom >= rootTop - marginPx;
}

interface YouGlishWidgetProps {
  lemma: string;
  scrollContainer: HTMLElement | null;
}

export function YouGlishWidget({ lemma, scrollContainer }: YouGlishWidgetProps) {
  const sectionRef = useRef<HTMLElement | null>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const widgetRef = useRef<YGWidgetInstance | null>(null);
  const mountedRef = useRef<boolean>(true);
  const activeLemmaRef = useRef<string>(lemma);
  const loadedLemmaRef = useRef<string | null>(null);
  const lastFetchedStatusRef = useRef<'ready' | 'empty' | 'error'>('ready');
  const suppressAutoplayTimerRef = useRef<number | null>(null);
  const suppressAutoplayRef = useRef<boolean>(false);
  const wasInPlayZoneRef = useRef<boolean>(false);

  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine,
  );
  const [inLoadZone, setInLoadZone] = useState<boolean>(false);
  const [status, setStatus] = useState<WidgetStatus>('idle');
  const [totalResults, setTotalResults] = useState<number | null>(null);

  activeLemmaRef.current = lemma;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (suppressAutoplayTimerRef.current !== null) {
        window.clearTimeout(suppressAutoplayTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
    };
    const handleOffline = () => {
      setIsOnline(false);
      widgetRef.current?.pause?.();
      setStatus('offline');
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Observe when the pronunciation block enters the load zone (with small reserve)
  // and pause playback if the user scrolls far away from the block.
  useEffect(() => {
    const target = sectionRef.current;
    if (!target) return;

    const loadObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          setInLoadZone(entry.isIntersecting);
        }
      },
      {
        root: scrollContainer,
        rootMargin: `0px 0px ${LOAD_MARGIN_PX}px 0px`,
        threshold: 0,
      },
    );

    const farPauseObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (wasInPlayZoneRef.current && !entry.isIntersecting) {
            widgetRef.current?.pause?.();
          }
          wasInPlayZoneRef.current = entry.isIntersecting;
        }
      },
      {
        root: scrollContainer,
        rootMargin: `${FAR_PAUSE_MARGIN_PX}px 0px ${FAR_PAUSE_MARGIN_PX}px 0px`,
        threshold: 0,
      },
    );

    loadObserver.observe(target);
    farPauseObserver.observe(target);

    return () => {
      loadObserver.disconnect();
      farPauseObserver.disconnect();
    };
  }, [scrollContainer]);

  // Trigger widget initialization/fetch strictly when block is in view.
  // Also synchronously guard against scrollToTop() race when switching words.
  useEffect(() => {
    const currentlyInZone =
      inLoadZone && isElementInZone(sectionRef.current, scrollContainer, LOAD_MARGIN_PX);

    // If word changed, always stop any previous clip immediately.
    if (loadedLemmaRef.current && loadedLemmaRef.current !== lemma) {
      widgetRef.current?.pause?.();
    }

    if (!currentlyInZone) {
      if (loadedLemmaRef.current !== lemma) {
        setTotalResults(null);
        setStatus('idle');
      }
      return;
    }

    if (!isOnline) {
      setStatus('offline');
      return;
    }

    // Already fetched this exact lemma; restore its status without refetching
    if (loadedLemmaRef.current === lemma && widgetRef.current) {
      setStatus(lastFetchedStatusRef.current);
      return;
    }

    let stale = false;
    setStatus('loading');
    setTotalResults(null);

    const startPausedFetch = async () => {
      try {
        const YG = await loadYouGlishApi();
        if (stale || !mountedRef.current) return;
        if (!isElementInZone(sectionRef.current, scrollContainer, LOAD_MARGIN_PX)) {
          setStatus('idle');
          return;
        }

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
            autoStart: 0,
            backgroundColor: '#FFFFFF',
            panelsBackgroundColor: '#F4F5F8',
            textColor: '#666A73',
            titleColor: '#666A73',
            captionColor: '#16171A',
            keywordColor: '#7D583A',
            markerColor: '#F6F1EC',
            linkColor: '#7D583A',
            captionSize: 21,
            videoQuality: 'default',
            events: {
              onFetchDone: (event) => {
                if (!mountedRef.current) return;
                setTotalResults(event.totalResult);
                const resolved = event.totalResult === 0 ? 'empty' : 'ready';
                lastFetchedStatusRef.current = resolved;
                setStatus(resolved);
              },
              onPlayerReady: () => {
                if (!mountedRef.current) return;
                if (lastFetchedStatusRef.current !== 'empty') {
                  lastFetchedStatusRef.current = 'ready';
                }
                setStatus((prev) =>
                  prev === 'empty' || prev === 'offline' || prev === 'idle' ? prev : 'ready',
                );
              },
              onPlayerStateChange: (event) => {
                if (suppressAutoplayRef.current && event.state === 1) {
                  widgetRef.current?.pause?.();
                }
              },
              onError: () => {
                if (!mountedRef.current) return;
                lastFetchedStatusRef.current = 'error';
                setStatus('error');
              },
            },
          });
        } else {
          // Stop any prior playback before switching to the new word
          widgetRef.current.pause?.();
        }

        // Guard briefly so YouTube buffering/cued transitions after fetch never autoplay
        suppressAutoplayRef.current = true;
        if (suppressAutoplayTimerRef.current !== null) {
          window.clearTimeout(suppressAutoplayTimerRef.current);
        }
        suppressAutoplayTimerRef.current = window.setTimeout(() => {
          suppressAutoplayRef.current = false;
        }, 1200);

        loadedLemmaRef.current = activeLemmaRef.current;
        widgetRef.current.fetch(activeLemmaRef.current, 'german');
      } catch {
        if (!stale && mountedRef.current) {
          lastFetchedStatusRef.current = 'error';
          setStatus('error');
        }
      }
    };

    void startPausedFetch();

    return () => {
      stale = true;
    };
  }, [lemma, inLoadZone, isOnline, scrollContainer]);

  // Ensure injected YouGlish iframe carries playsinline and current accessible title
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
  }, [lemma, status]);

  const youglishUrl = `https://youglish.com/pronounce/${encodeURIComponent(lemma)}/german`;
  const showMount = status === 'loading' || status === 'ready';
  const stageActive = status !== 'idle' && status !== 'offline';

  return (
    <section
      ref={sectionRef}
      className="pronunciation-section"
      aria-labelledby="section-pronunciation"
    >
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

      <div className={stageActive ? 'yg-stage yg-stage-active' : 'yg-stage'}>
        <div
          ref={hostRef}
          className={showMount ? 'yg-mount' : 'yg-mount yg-mount-hidden'}
        />

        {status === 'idle' && (
          <div className="yg-placeholder">
            <p className="yg-placeholder-text">
              Прокрутите, чтобы загрузить произношение
            </p>
          </div>
        )}

        {status === 'offline' && (
          <div className="yg-fallback" role="status">
            <p className="yg-fallback-text">
              Для произношения нужен интернет. Карточки и колода работают офлайн.
            </p>
          </div>
        )}

        {status === 'loading' && (
          <p className="yg-status-note" aria-live="polite">
            Загружаем пример для «{lemma}»…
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
            Нажмите воспроизведение в плеере, чтобы послушать живой пример.
          </p>
        )}
      </div>
    </section>
  );
}
