/**
 * Brings the section named in the address (`/account#profile`) into view once it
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
