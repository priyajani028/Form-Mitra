'use client';
import { Component, createRef, type ReactNode } from 'react';

/**
 * Motion helpers shared by the screens. All of them are calm (about 150–350 ms, ease-out), never move the layout,
 * and switch themselves off when the person asks the system for less motion.
 *
 * - `className="enter"` on any element that appears: it rises in once when it mounts (CSS only, see globals.css).
 * - `<Scene k={...}>`: when `k` changes, the old content fades out on top while the new content rises in.
 * - `viewTransition(update, ready)`: runs a DOM change (such as a route change) as a View Transition where supported.
 */

export function reducedMotion(): boolean {
  try {
    return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

interface SceneProps {
  /** Change this to play the transition, for example the step and field number. */
  k: string | number;
  /** `cards` stacks cards with a gap and lets each one rise in turn; `text` cross-fades a line of text. */
  kind?: 'cards' | 'text';
  className?: string;
  children?: ReactNode;
  /** Rendered after the content and kept across changes of `k` (it does not cross-fade), e.g. the "Your form" strip. */
  after?: ReactNode;
}

interface Ghost {
  node: HTMLElement;
  top: number;
  left: number;
  width: number;
}

/**
 * Content that cross-fades when `k` changes. Just before React swaps the content, a static copy of the old content
 * is taken, with its place on screen; it sits on top exactly there, fades out and is then removed.
 * The copy is plain DOM (no React, no handlers), inert, hidden from assistive tech, and positioned absolutely so it
 * never changes the layout. The new content is mounted fresh, so its enter animation plays.
 */
export class Scene extends Component<SceneProps> {
  private live = createRef<HTMLDivElement>();
  private ghosts = createRef<HTMLDivElement>();
  private timers: number[] = [];

  getSnapshotBeforeUpdate(prev: SceneProps): Ghost | null {
    if (prev.k === this.props.k || reducedMotion()) return null;
    const el = this.live.current;
    if (!el || !el.childNodes.length) return null;
    const r = el.getBoundingClientRect();
    return { node: el.cloneNode(true) as HTMLElement, top: r.top, left: r.left, width: r.width };
  }

  componentDidUpdate(prev: SceneProps, _state: unknown, ghost: Ghost | null): void {
    const layer = this.ghosts.current;
    // A new scene starts at its top when the scene itself scrolls (the cards area on a phone).
    const root = layer?.parentElement;
    if (prev.k !== this.props.k && root && root.scrollTop > 0) root.scrollTop = 0;
    if (!ghost || !layer) return;
    const copy = ghost.node;
    copy.className = 'scene-ghost';
    copy.setAttribute('aria-hidden', 'true');
    copy.setAttribute('inert', '');
    // No duplicate ids or form-control names while the copy is on the page.
    copy.querySelectorAll('[id], [name]').forEach((n) => {
      n.removeAttribute('id');
      n.removeAttribute('name');
    });
    // Same place on screen as the old content, even if the scene itself moved (the question above grew, say).
    const at = layer.getBoundingClientRect();
    copy.style.top = `${ghost.top - at.top}px`;
    copy.style.left = `${ghost.left - at.left}px`;
    copy.style.width = `${ghost.width}px`;
    layer.appendChild(copy);
    const timer = window.setTimeout(() => {
      copy.remove();
      this.timers = this.timers.filter((t) => t !== timer);
    }, 420);
    this.timers.push(timer);
  }

  componentWillUnmount(): void {
    this.timers.forEach((t) => window.clearTimeout(t));
  }

  render() {
    const { k, kind = 'cards', className = '', children, after } = this.props;
    return (
      <div className={`scene ${kind} ${className}`}>
        <div className="scene-ghosts" ref={this.ghosts} aria-hidden="true" />
        <div key={k} className="scene-live" ref={this.live}>
          {children}
        </div>
        {after}
      </div>
    );
  }
}

type VTDocument = Document & {
  startViewTransition?: (cb: () => Promise<void> | void) => { ready: Promise<void>; finished: Promise<void>; updateCallbackDone: Promise<void> };
};

/**
 * Runs `update` inside a View Transition where the browser has one, so the old screen fades out while the new one
 * rises in. `ready` says when the new screen is on the page (for a route change that loads after `update`); the
 * transition waits for it, at most `timeout` ms. Without support, or with reduced motion, `update` simply runs.
 */
export function viewTransition(update: () => void, ready?: () => boolean, timeout = 1500): void {
  const d = typeof document !== 'undefined' ? (document as VTDocument) : null;
  if (!d?.startViewTransition || reducedMotion()) {
    update();
    return;
  }
  try {
    const vt = d.startViewTransition(
      () =>
        new Promise<void>((resolve) => {
          update();
          if (!ready) return resolve();
          const t0 = Date.now();
          // Polled with timers: animation frames are paused while a transition waits for its new screen.
          const check = () => (ready() || Date.now() - t0 > timeout ? resolve() : void window.setTimeout(check, 40));
          check();
        }),
    );
    const quiet = () => {
      /* a skipped transition is fine: the new screen is shown without animation */
    };
    vt.ready.catch(quiet);
    vt.finished.catch(quiet);
    vt.updateCallbackDone.catch(quiet);
  } catch {
    update();
  }
}
