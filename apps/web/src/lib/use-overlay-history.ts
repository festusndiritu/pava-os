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

function hasMarker(): boolean {
  return !!(window.history.state && window.history.state[MARKER]);
}

function onPopState() {
  if (ownPops > 0) {
    ownPops--;
    return;
  }
  const top = entries[entries.length - 1];
  if (!top) return;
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
    listening = true;
  }
  const entry: Entry = { id: Symbol('overlay'), close };
  entries.push(entry);
  window.history.pushState({ [MARKER]: true }, '');

  return () => {
    const at = entries.indexOf(entry);
    if (at !== -1) entries.splice(at, 1);
    // Remove the entry this overlay pushed, but only if it is still the current one. If the page has since
    // navigated elsewhere (a link inside a menu sheet), going back now would undo that navigation.
    if (hasMarker()) {
      ownPops++;
      window.history.back();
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
