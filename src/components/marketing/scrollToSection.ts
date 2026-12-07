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
