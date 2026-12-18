import { waDigits } from './phone';

/** A phone or tablet: wa.me links already hand off to the WhatsApp app there. */
function isMobileDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const mobileUa = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  return coarse || mobileUa;
}

/** A `https://wa.me/<number>` link as built by `waHref`. */
export function isWhatsAppLink(href: string | undefined): href is string {
  return !!href && /^https:\/\/wa\.me\//.test(href);
}

/**
 * Click handler for a WhatsApp link. On a phone the link opens the WhatsApp app as it is. On a computer a
 * wa.me link would open a browser tab (and a new one every time), so it goes straight to the installed
 * WhatsApp app instead with the `whatsapp://` link, and no tab is opened.
 */
export function onWhatsAppLinkClick(e: { preventDefault: () => void }, href: string) {
  if (isMobileDevice()) return;
  e.preventDefault();
  const phone = href.replace('https://wa.me/', '').split(/[?#]/)[0];
  window.location.href = `whatsapp://send?phone=${waDigits(phone)}`;
}
