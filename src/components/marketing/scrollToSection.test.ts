import { afterEach, describe, expect, it, vi } from 'vitest';
import { scrollToHash } from './scrollToSection';

describe('scrollToHash', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    vi.useRealTimers();
  });

  it('scrolls to a section that is already there', () => {
    document.body.innerHTML = '<section id="card-payment"></section>';
    const target = document.getElementById('card-payment')!;
    target.scrollIntoView = vi.fn();
    scrollToHash('#card-payment');
    expect(target.scrollIntoView).toHaveBeenCalledWith({ behavior: 'auto', block: 'start' });
  });

  it('waits for a section that renders later', () => {
    vi.useFakeTimers();
    scrollToHash('#card-payment');
    const target = document.createElement('section');
    target.id = 'card-payment';
    target.scrollIntoView = vi.fn();
    document.body.append(target);
    vi.advanceTimersToNextFrame();
    expect(target.scrollIntoView).toHaveBeenCalledOnce();
  });
});
