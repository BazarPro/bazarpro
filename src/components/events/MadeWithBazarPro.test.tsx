import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { useInstanceConfig } from '../../hooks/useInstanceConfig';
import { MadeWithBazarPro } from './MadeWithBazarPro';

vi.mock('../../hooks/useInstanceConfig', () => ({ useInstanceConfig: vi.fn() }));

type InstanceConfig = ReturnType<typeof useInstanceConfig>;

function renderLink(isSingle: boolean, eventType?: string) {
  vi.mocked(useInstanceConfig).mockReturnValue({ isSingle } as InstanceConfig);
  render(
    <MemoryRouter>
      <MadeWithBazarPro eventType={eventType} />
    </MemoryRouter>
  );
  return screen.getByRole('link', { name: 'BazarPro' });
}

describe('MadeWithBazarPro', () => {
  it('leads to the page for the kind of bazaar', () => {
    expect(renderLink(false, 'bikeExchange')).toHaveAttribute(
      'href',
      'https://bazarpro.de/fahrradboerse'
    );
  });

  it('leads to the features without a known kind', () => {
    expect(renderLink(false, undefined)).toHaveAttribute('href', 'https://bazarpro.de/features');
  });

  it('links to bazarpro.de from a self-hosted instance', () => {
    expect(renderLink(true, 'kidsBazaar')).toHaveAttribute(
      'href',
      'https://bazarpro.de/kinderbasar'
    );
  });
});
