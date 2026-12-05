import type { ComponentType } from 'react';
import { useEffect, useRef, useState } from 'react';
import { Ambience } from '../audio/ambience';
import { SPECIES } from '../sim/species';
import { useReducedMotion } from '../state/motion';
import { useShallow } from 'zustand/react/shallow';
import { effectsBlocked, useAquarium } from '../state/store';
import type { EffectsNotice, LoadError, Viewpoint } from '../state/store';
import {
  AmbientIcon,
  CloseUpIcon,
  FeedIcon,
  FollowIcon,
  FullscreenIcon,
  RoomIcon,
  SofaIcon,
  SoundIcon,
  TankIcon,
} from './icons';
import { CareActions, FishName } from './Care';
import { Clock } from './Clock';
import { fullscreenSupported, toggleFullscreen, useFullscreen } from './fullscreen';
import { onRadioGroupKeyDown } from './radioGroup';
import './hud.css';

const VIEWS: { id: Viewpoint; label: string; key: string; Icon: ComponentType }[] = [
  { id: 'sofa', label: 'Sofa', key: '1', Icon: SofaIcon },
  { id: 'tank', label: 'Tank', key: '2', Icon: TankIcon },
  { id: 'glass', label: 'Up close', key: '3', Icon: CloseUpIcon },
  { id: 'room', label: 'Room', key: '4', Icon: RoomIcon },
  { id: 'follow', label: 'Follow a fish', key: '5', Icon: FollowIcon },
];

const ambience = new Ambience();
const IDLE_MS = 7000;
const NOTICE_MS = 8000;

const reload = () => window.location.reload();

const FeedAnnouncement = () => {
  const feedRequest = useAquarium((state) => state.feedRequest);
  const previous = useRef(feedRequest);
  const [announcement, setAnnouncement] = useState<{ id: number; text: string } | null>(null);

  useEffect(() => {
    if (feedRequest === previous.current) return;
    previous.current = feedRequest;
    setAnnouncement({ id: feedRequest, text: 'Food added to the tank.' });
    const timer = window.setTimeout(() => setAnnouncement(null), 2500);
    return () => window.clearTimeout(timer);
  }, [feedRequest]);

  return (
    <span className="hud__sr-only" role="status" aria-live="polite" aria-atomic="true">
      {announcement && <span key={announcement.id}>{announcement.text}</span>}
    </span>
  );
};

const LOAD_ERRORS: Record<
  LoadError,
  { title: string; body: string; action: string; retry: 'remount' | 'reload'; busy?: boolean }
> = {
  webgl: {
    title: 'This aquarium needs WebGL',
    body: 'Your browser could not start WebGL, which draws the room and the fish. Turning on hardware acceleration in the browser settings, or opening the page in another browser, usually helps.',
    action: 'Reload',
    retry: 'reload',
  },
  assets: {
    title: 'The fish did not arrive',
    body: 'Their models failed to download. Check your connection and try again.',
    action: 'Retry',
    retry: 'remount',
  },
  timeout: {
    title: 'The fish are taking a while',
    body: 'Their models are still not here after 25 seconds. The connection may be slow or stuck.',
    action: 'Retry',
    retry: 'remount',
  },
  'context-lost': {
    title: 'The graphics were reset',
    body: 'The graphics card dropped the scene. Recovering… If the room does not come back, reload the page.',
    action: 'Reload',
    retry: 'reload',
    busy: true,
  },
  crash: {
    title: 'Something went wrong drawing the room',
    body: 'Reloading the page usually brings it back.',
    action: 'Reload',
    retry: 'reload',
  },
};

/** Shown when High quality fell back to Lite, so the switch is never silent. */
const EFFECTS_NOTICES: Record<EffectsNotice, string> = {
  retry:
    'The High quality effects did not download, so the room is on Lite. Choose High quality to try again.',
  reload: 'The High quality effects did not download. Reload the page to try again.',
  update: 'A new version of the aquarium is available. Reload to get High quality back.',
  crash: 'The High quality effects stopped working, so the room switched to Lite.',
};

export const Hud = () => {
  // Picks only what the HUD shows; the clock reads `displayHour` on its own so Day cycle does not
  // re-render the rest of the bar.
  const state = useAquarium(
    useShallow((s) => ({
      ready: s.ready,
      loadError: s.loadError,
      effectsNotice: s.effectsNotice,
      qualityNotice: s.qualityNotice,
      fishCount: s.fishCount,
      viewpoint: s.viewpoint,
      ambient: s.ambient,
      sound: s.sound,
      weather: s.weather,
      quality: s.quality,
      snapshotRequest: s.snapshotRequest,
      retryLoad: s.retryLoad,
      setEffectsNotice: s.setEffectsNotice,
      dismissQualityNotice: s.dismissQualityNotice,
      setViewpoint: s.setViewpoint,
      setAmbient: s.setAmbient,
      requestFeed: s.requestFeed,
      toggleSound: s.toggleSound,
      setQuality: s.setQuality,
    }))
  );
  const [idle, setIdle] = useState(false);
  const [hint, setHint] = useState(true);
  const [hidden, setHidden] = useState(false);
  const [snapshotToast, setSnapshotToast] = useState(false);
  const lastSnapshot = useRef(state.snapshotRequest);
  const barRef = useRef<HTMLElement>(null);
  const revealRef = useRef<HTMLButtonElement>(null);
  const wasHidden = useRef(false);
  const previousControl = useRef<HTMLElement | null>(null);
  const reducedMotion = useReducedMotion();
  const fullscreen = useFullscreen();
  const [canFullscreen] = useState(fullscreenSupported);

  useEffect(() => {
    if (state.sound) ambience.start();
    else ambience.stop();
  }, [state.sound]);

  useEffect(() => {
    ambience.setRain(state.weather === 'rain');
  }, [state.weather]);

  useEffect(() => {
    if (state.snapshotRequest === lastSnapshot.current) return;
    lastSnapshot.current = state.snapshotRequest;
    setSnapshotToast(true);
    const timer = window.setTimeout(() => setSnapshotToast(false), 2600);
    return () => window.clearTimeout(timer);
  }, [state.snapshotRequest]);

  useEffect(() => {
    if (!state.ready) return;
    const bar = barRef.current;
    // A mouse or pen resting on the bar, or keyboard focus inside it, keeps the HUD awake: an
    // idle bar would swallow the click that is about to come. Touch has no hover, so a faded bar
    // still takes one tap to wake.
    let hovered = false;
    const heldAwake = () => hovered || bar?.querySelector(':focus-visible') != null;
    const sleep = () => {
      if (!heldAwake()) setIdle(true);
    };
    let timer = window.setTimeout(sleep, IDLE_MS);
    const wake = () => {
      setIdle(false);
      window.clearTimeout(timer);
      timer = window.setTimeout(sleep, IDLE_MS);
    };
    const enter = (event: PointerEvent) => {
      if (event.pointerType !== 'touch') hovered = true;
    };
    // Leaving the bar or its focus re-arms the timer that a held bar skipped.
    const leave = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      hovered = false;
      wake();
    };
    const hintTimer = window.setTimeout(() => setHint(false), 9000);
    window.addEventListener('pointermove', wake);
    window.addEventListener('pointerdown', wake);
    window.addEventListener('keydown', wake);
    bar?.addEventListener('pointerenter', enter);
    bar?.addEventListener('pointerleave', leave);
    bar?.addEventListener('focusout', wake);
    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(hintTimer);
      window.removeEventListener('pointermove', wake);
      window.removeEventListener('pointerdown', wake);
      window.removeEventListener('keydown', wake);
      bar?.removeEventListener('pointerenter', enter);
      bar?.removeEventListener('pointerleave', leave);
      bar?.removeEventListener('focusout', wake);
    };
  }, [state.ready]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement) return;
      // Browser shortcuts (Ctrl/Cmd+F and friends) are not ours.
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const store = useAquarium.getState();
      const view = VIEWS.find((v) => v.key === event.key);
      if (view) store.setViewpoint(view.id);
      else if (event.key === 'f') store.requestFeed();
      else if (event.key === 't') store.requestTap();
      else if (event.key === 'w') store.wipeGlass();
      else if (event.key === 'F') toggleFullscreen();
      else if (event.key === 'a') store.setAmbient(!store.ambient);
      else if (event.key === 'h') setHidden((value) => !value);
      else if (event.key === 'm') store.toggleSound();
      else if (event.key === 'r') store.toggleWeather();
      else if (event.key === 'p') store.requestSnapshot();
      else if (event.key === '[' && store.viewpoint === 'follow') store.cycleFollowedFish(-1);
      else if (event.key === ']' && store.viewpoint === 'follow') store.cycleFollowedFish(1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (hidden) {
      const active = document.activeElement;
      if (active instanceof HTMLElement && barRef.current?.contains(active)) {
        previousControl.current = active;
      }
      revealRef.current?.focus();
    } else if (wasHidden.current) {
      const target =
        previousControl.current?.isConnected === true
          ? previousControl.current
          : barRef.current?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]');
      target?.focus();
      previousControl.current = null;
    }
    wasHidden.current = hidden;
  }, [hidden]);

  // The Lite notice clears itself; the Lite label on the quality button stays as the record.
  useEffect(() => {
    if (!state.qualityNotice) return;
    const timer = window.setTimeout(useAquarium.getState().dismissQualityNotice, NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [state.qualityNotice]);

  const loadError = state.loadError ? LOAD_ERRORS[state.loadError] : null;
  const effectsNotice = state.effectsNotice;
  const highBlocked = effectsBlocked(effectsNotice);
  const veiled = !state.ready || loadError !== null;
  const controlsInactive = idle || hidden;
  const species = SPECIES.map((s) => s.label.toLowerCase()).join(', ');

  return (
    <div
      className="hud"
      data-idle={idle}
      data-hidden={hidden}
      data-motion={reducedMotion ? 'reduced' : 'full'}
    >
      <div className={`loading ${veiled ? '' : 'loading--done'}`} aria-hidden={!veiled}>
        {(!loadError || loadError.busy) && <div className="loading__ripple" />}
        {loadError ? (
          <div className="loading__error" role="alert">
            <h2>{loadError.title}</h2>
            <p>{loadError.body}</p>
            <button
              className="button button--primary"
              onClick={loadError.retry === 'remount' ? state.retryLoad : reload}
            >
              {loadError.action}
            </button>
          </div>
        ) : (
          <p>Filling the tank…</p>
        )}
      </div>

      <header className="hud__title" aria-hidden={controlsInactive || undefined}>
        <h1>Vibe Aquarium</h1>
        {state.ready && (
          <p>
            {state.fishCount} fish · {species}
          </p>
        )}
      </header>

      {effectsNotice && (
        <div className="hud__notice" role="status">
          <p>{EFFECTS_NOTICES[effectsNotice]}</p>
          {highBlocked ? (
            <button className="button button--primary" onClick={reload}>
              Reload
            </button>
          ) : (
            <button className="button" onClick={() => state.setEffectsNotice(null)}>
              Dismiss
            </button>
          )}
        </div>
      )}

      <p
        className={`hud__hint ${hint && state.ready ? '' : 'hud__hint--gone'}`}
        aria-hidden={controlsInactive || undefined}
      >
        Click water to feed · click a fish to follow · drag to orbit · R for rain · H hides panel
      </p>

      {/* The post-stack notice above says more, so this one waits while it shows. */}
      <div className="hud__toast" role="status">
        {snapshotToast && !effectsNotice && <span className="hud__toast-text">Snapshot saved</span>}
        {state.qualityNotice && !effectsNotice && !snapshotToast && (
          <button
            className="hud__toast-text"
            onClick={state.dismissQualityNotice}
            title="The frame rate stayed low, so post-processing is off. Dismiss"
          >
            Switched to Lite for performance
          </button>
        )}
      </div>

      <FeedAnnouncement />
      <div aria-hidden={controlsInactive || undefined} inert={controlsInactive}>
        <FishName />
        {state.ready && <CareActions />}
      </div>

      {(idle || hidden) && (
        <button
          ref={revealRef}
          className="button hud__reveal"
          onClick={() => {
            setIdle(false);
            setHidden(false);
          }}
          aria-label={hidden ? 'Show controls (H)' : 'Show controls'}
        >
          Show controls
        </button>
      )}

      <nav
        className="hud__bar"
        aria-label="Aquarium controls"
        aria-hidden={controlsInactive || undefined}
        inert={controlsInactive}
        ref={barRef}
      >
        <Clock />

        <section className="hud__group hud__views" aria-label="Viewpoint">
          <div
            className="segmented segmented--views"
            role="radiogroup"
            aria-label="Viewpoint"
            onKeyDown={onRadioGroupKeyDown}
          >
            {VIEWS.map((view) => (
              <button
                key={view.id}
                role="radio"
                aria-checked={state.viewpoint === view.id}
                tabIndex={state.viewpoint === view.id ? 0 : -1}
                className={state.viewpoint === view.id ? 'is-active' : ''}
                onClick={() => state.setViewpoint(view.id)}
                title={`${view.label} (${view.key})`}
              >
                <view.Icon />
                <span className="hud__label">{view.label}</span>
              </button>
            ))}
          </div>
          <button
            className={`button hud__ambient ${state.ambient ? 'is-active' : ''}`}
            onClick={() => state.setAmbient(!state.ambient)}
            aria-pressed={state.ambient}
            title="Ambient mode: drift through the shots on its own (A)"
          >
            <AmbientIcon />
            <span className="hud__label">Ambient</span>
          </button>
        </section>

        <section className="hud__group hud__actions">
          <button
            className="button button--primary hud__feed"
            onClick={state.requestFeed}
            disabled={veiled}
            title="Feed (F)"
          >
            <FeedIcon />
            <span className="hud__label">Feed</span>
          </button>
          <button
            className={`button hud__sound ${state.sound ? 'is-active' : ''}`}
            onClick={state.toggleSound}
            aria-pressed={state.sound}
            title="Ambient sound (M)"
          >
            <SoundIcon on={state.sound} />
            <span className="hud__label">{state.sound ? 'Sound on' : 'Sound off'}</span>
          </button>
          <button
            className="button hud__quality"
            onClick={() => state.setQuality(state.quality === 'low' ? 'high' : 'low')}
            disabled={highBlocked && state.quality === 'low'}
            title="Rendering quality"
          >
            {/* On phones the bar shows HQ in place of "High quality". High without depth of field
                is an automatic step, so it still reads as High. */}
            <span className="hud__icon" aria-hidden="true">
              {state.quality === 'low' ? 'Lite' : 'HQ'}
            </span>
            <span className="hud__label">{state.quality === 'low' ? 'Lite' : 'High quality'}</span>
          </button>
          {canFullscreen && (
            <button
              className={`button hud__fullscreen ${fullscreen ? 'is-active' : ''}`}
              onClick={toggleFullscreen}
              aria-pressed={fullscreen}
              title="Fullscreen (Shift+F)"
            >
              <FullscreenIcon on={fullscreen} />
              <span className="hud__label">Fullscreen</span>
            </button>
          )}
        </section>
      </nav>
    </div>
  );
};
