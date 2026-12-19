'use client';

import { useEffect, useRef } from 'react';

/**
 * Makes the system Back button (and a browser's Back) close the open sheet, drawer or dialog instead of
 * leaving the page, which on an installed phone app means closing the app.
 *
 * Every open overlay owns one history entry. Opening pushes it, Back closes the top overlay, and closing
 * by any other route (the X, Escape, a save) removes the entry it pushed. Stacked overlays close one at a
 * time, top first. One listener serves all of them.
 */

const MARKER = 'pavaOverlay';

type Entry = { id: symbol; close: () => void };
const entries: Entry[] = [];
// history.back() is asynchronous and fires a popstate of its own. Pops we caused are counted so they are not
// mistaken for the person pressing Back.
let ownPops = 0;
let listening = false;
// A link tapped inside a sheet starts the page change and closes the sheet at the same moment, before the router
// has written its own history entry. Stepping back then would undo the navigation, so for a short while after a
// navigation starts, closing leaves the entry where it is (see the popstate handler for how it is skipped later).
let navigatingUntil = 0;

function hasMarker(): boolean {
  return !!(window.history.state && window.history.state[MARKER]);
}

/** Call just before navigating from inside an overlay in code (`router.push`). Same-page links are detected on their own. */
export function noteNavigation() {
  navigatingUntil = Date.now() + 2000;
}

function onLinkClick(e: MouseEvent) {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
  if (!a || (a.target && a.target !== '_self') || a.hasAttribute('download')) return;
  if (a.origin !== window.location.origin) return;
  if (a.pathname === window.location.pathname && a.search === window.location.search) return;
  noteNavigation();
}

function onPopState() {
  if (ownPops > 0) {
    ownPops--;
    return;
  }
  const top = entries[entries.length - 1];
  if (!top) {
    // Back has landed on an entry a closed overlay left behind (a navigation prevented it being removed).
    // There is nothing to close, so keep going rather than make the person press Back twice.
    if (hasMarker()) {
      ownPops++;
      window.history.back();
    }
    return;
  }
  // Back has used up the top overlay's entry. Put one back so the overlay still has it while it decides: a form
  // with unsaved changes asks first, and if the person stays, nothing has changed. When the overlay does close,
  // its cleanup removes this entry.
  window.history.pushState({ [MARKER]: true }, '');
  top.close();
}

/** Registers an open overlay. Returns the function that unregisters it when the overlay closes. */
export function registerOverlayEntry(close: () => void): () => void {
  if (!listening) {
    window.addEventListener('popstate', onPopState);
    document.addEventListener('click', onLinkClick, true);
    listening = true;
  }
  const entry: Entry = { id: Symbol('overlay'), close };
  entries.push(entry);
  window.history.pushState({ [MARKER]: true }, '');

  return () => {
    const at = entries.indexOf(entry);
    if (at !== -1) entries.splice(at, 1);
    // Remove the entry this overlay pushed, but only if it is still the current one and no navigation is on its
    // way. If the page has navigated elsewhere, or is about to (a link inside a menu sheet), going back now would
    // undo that navigation.
    if (hasMarker()) {
      if (Date.now() >= navigatingUntil) {
        ownPops++;
        window.history.back();
      } else {
        navigatingUntil = 0; // used up: it covered this one close
      }
    }
  };
}

/**
 * Back closes this overlay while `active`. `onBack` is called when the person presses Back; it should do
 * whatever closing normally does (including any unsaved-changes prompt).
 */
export function useOverlayHistory(onBack: () => void, active = true) {
  const latest = useRef(onBack);
  useEffect(() => {
    latest.current = onBack;
  });
  useEffect(() => {
    if (!active) return;
    return registerOverlayEntry(() => latest.current());
  }, [active]);
}

/**
 * A reload with an overlay open leaves its history entry behind with nothing on screen to close, so the first
 * Back would appear to do nothing. Remove it once, when the app starts.
 */
export function clearStaleOverlayEntry() {
  if (entries.length === 0 && hasMarker()) {
    ownPops++;
    window.history.back();
  }
}
