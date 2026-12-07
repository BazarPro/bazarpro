import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import i18n from '../../../i18n';
import { EVENT_TYPES } from '../../../lib/eventTypes';
import { BazaarTypePage } from './BazaarTypePage';
import { ComparisonPage } from './ComparisonPage';

vi.mock('../../../components/seo/Seo', () => ({ Seo: () => null }));
vi.mock('../../../components/layout/Footer', () => ({ Footer: () => null }));
vi.mock('../landing/components/LandingCTA', () => ({ LandingCTA: () => null }));
vi.mock('../../../hooks/useFeatureFlags', () => ({
  useFeatureFlags: () => ({ isDemoMode: false }),
}));
vi.mock('./components/useStartActions', () => ({
  useStartActions: () => ({
    isAuthenticated: false,
    registrationOpen: true,
    goToOrganizer: vi.fn(),
    goToSeller: vi.fn(),
  }),
}));

/** A missing text shows its key, e.g. "bazaarPages.skiBazaar.faq.cost.question". */
function expectNoMissingTexts(container: HTMLElement) {
  expect(container.textContent).not.toMatch(/\b(bazaarPages|comparison|eventTypes)\.\w+/);
}

describe.each(['de', 'en'])('search pages in %s', (language) => {
  it.each(EVENT_TYPES.map((type) => type.id))('shows the page for %s', async (type) => {
    await i18n.changeLanguage(language);
    const { container } = render(
      <MemoryRouter>
        <BazaarTypePage type={type} />
      </MemoryRouter>
    );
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
    const { container } = render(
      <MemoryRouter>
        <ComparisonPage />
      </MemoryRouter>
    );
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.getAllByRole('row')).toHaveLength(7);
    expectNoMissingTexts(container);
  });
});
