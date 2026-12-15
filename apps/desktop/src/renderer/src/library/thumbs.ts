import { relativeTime } from '@velair/core';
import type { Translator } from '@velair/shared';
import { useEffect, useState, type RefObject } from 'react';
import { invoke } from '../lib/api';

const cache = new Map<string, Promise<string | null>>();

/** Quick Look thumbnail of a file the Library knows, fetched once per path and size. */
export function useThumbnail(path: string | null, size: number): string | null | undefined {
  const [state, setState] = useState<{ key: string; src: string | null } | null>(null);
  const key = path ? `${size}|${path}` : '';
  useEffect(() => {
    if (!path) return undefined;
    let p = cache.get(key);
    if (!p) {
      p = invoke('library/thumbnail', { path, size: size * window.devicePixelRatio }).catch(() => null);
      cache.set(key, p);
    }
    let live = true;
    void p.then((src) => live && setState({ key, src }));
    return () => {
      live = false;
    };
  }, [key, path, size]);
  return state?.key === key ? state.src : undefined;
}

/** True once the element has scrolled near the viewport: hundreds of tiles only load what shows. */
export function useNearViewport(ref: RefObject<Element | null>): boolean {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || seen) return undefined;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setSeen(true);
      },
      { rootMargin: '400px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [ref, seen]);
  return seen;
}

export function formatRelative(t: Translator, at: number): string {
  const { value, unit } = relativeTime(at, Date.now());
  return new Intl.RelativeTimeFormat(t.locale, { numeric: 'auto' }).format(value, unit);
}
