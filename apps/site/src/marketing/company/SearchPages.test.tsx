// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import i18n from '@app/i18n';
import { EVENT_TYPES } from '@app/lib/eventTypes';
import { BazaarTypeContent } from './BazaarTypePage';
import { ComparisonContent } from './ComparisonPage';
import { SwitchContent } from './SwitchPage';

vi.mock('../landing/components/LandingCTA', () => ({ LandingCTA: () => null }));

/** A missing text shows its key, e.g. "bazaarPages.skiBazaar.faq.cost.question". */
function expectNoMissingTexts(container: HTMLElement) {
  expect(container.textContent).not.toMatch(/\b(bazaarPages|comparison|switching|eventTypes)\.\w+/);
}

describe.each(['de', 'en'])('search pages in %s', (language) => {
  it.each(EVENT_TYPES.map((type) => type.id))('shows the page for %s', async (type) => {
    await i18n.changeLanguage(language);
    const { container } = render(<BazaarTypeContent type={type} />);
    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument();
    // Four steps and at least four questions
    expect(screen.getAllByRole('listitem').length).toBeGreaterThanOrEqual(4);
    expect(container.querySelectorAll('details').length).toBeGreaterThanOrEqual(4);
    // The start opens the wizard with this template
    expect(container.querySelectorAll('a[href^="/"]').length).toBeGreaterThan(0);
    expectNoMissingTexts(container);
  });

  it('shows the comparison', async () => {
    await i18n.changeLanguage(language);
    const { container } = render(<ComparisonContent />);
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.getAllByRole('row')).toHaveLength(7);
    expectNoMissingTexts(container);
  });

  it('shows how to switch', async () => {
    await i18n.changeLanguage(language);
    const { container } = render(<SwitchContent />);
    expect(screen.getByRole('figure')).toHaveTextContent('Anna Bauer');
    expectNoMissingTexts(container);
  });
});
