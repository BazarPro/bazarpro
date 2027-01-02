import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Id } from '../../../../lib/api/types';
import { EventTypePicker } from './EventTypePicker';

const props = () => ({ onPick: vi.fn(), onCopy: vi.fn(), onSkip: vi.fn() });

describe('EventTypePicker', () => {
  it('lists every template, marks the chosen one, and starts without one at the end', () => {
    const calls = props();
    render(<EventTypePicker selected="kidsBazaar" {...calls} />);
    fireEvent.click(screen.getByRole('button', { name: /Skibasar/ }));
    expect(calls.onPick).toHaveBeenCalledWith('skiBazaar');
    expect(screen.getByRole('button', { name: /^Kinderbasar/ })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    // Without past events there is nothing to repeat
    expect(screen.queryByTestId('repeat-last')).not.toBeInTheDocument();
    const rows = screen.getAllByRole('button');
    fireEvent.click(rows[rows.length - 1]);
    expect(calls.onSkip).toHaveBeenCalled();
    expect(rows[rows.length - 1]).toHaveTextContent('Ohne Vorlage');
  });

  it('repeats the last bazaar with one tap, an older one from the list', () => {
    const calls = props();
    const event = (id: string, title: string, year: number) => ({
      _id: id as Id<'events'>,
      title,
      startDate: Date.UTC(year, 2, 14, 9),
      coverImage: undefined,
    });
    render(
      <EventTypePicker
        {...calls}
        pastEvents={[event('e2', 'Frühjahrsbasar', 2026), event('e1', 'Herbstbasar', 2025)]}
      />
    );
    const last = screen.getByTestId('repeat-last');
    expect(last).toHaveTextContent('Letzten Basar wiederholen');
    expect(last).toHaveTextContent('Frühjahrsbasar, 14. März 2026');
    fireEvent.click(last);
    expect(calls.onCopy).toHaveBeenCalledWith('e2');
    expect(screen.getByRole('combobox', { name: 'Einen anderen wiederholen' })).toBeInTheDocument();
  });
});
