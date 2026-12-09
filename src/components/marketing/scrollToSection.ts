import type { MouseEvent } from 'react';

/**
 * For a link to a section of the same page (`href="#sortieren"`): scrolls there smoothly,
 * unless the visitor prefers reduced motion, and keeps the address as it is. Without
 * JavaScript, as on the marketing site, the browser follows the link itself.
 */
export function scrollToSection(event: MouseEvent<HTMLAnchorElement>) {
  const target = document.getElementById(decodeURIComponent(event.currentTarget.hash.slice(1)));
  if (!target) return;
  event.preventDefault();
  const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  target.scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'start' });
}

/**
 * Brings the section named in the address (`/features#card-payment`) into view once it
 * is on the page. The page may still be rendering when the route changes, so this looks
 * for it on every frame for up to two seconds. Returns a function that stops looking.
 */
export function scrollToHash(hash: string, timeoutMs = 2000): () => void {
  const id = decodeURIComponent(hash.replace(/^#/, ''));
  const until = performance.now() + timeoutMs;
  let frame = 0;
  const look = () => {
    const target = id ? document.getElementById(id) : null;
    if (target) {
      target.scrollIntoView({ behavior: 'auto', block: 'start' });
      return;
    }
    if (performance.now() < until) frame = requestAnimationFrame(look);
  };
  look();
  return () => cancelAnimationFrame(frame);
}
