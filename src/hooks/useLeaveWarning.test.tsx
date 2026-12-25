import { act, fireEvent, render, screen } from '@testing-library/react';
import { BrowserRouter, Link, Route, Routes, useNavigate } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import { useLeaveWarning } from './useLeaveWarning';

function Form({ dirty }: { dirty: boolean }) {
  const { dialog, allow } = useLeaveWarning(dirty);
  const navigate = useNavigate();
  return (
    <>
      <Link to="/list">Liste</Link>
      <button
        onClick={() => {
          allow();
          navigate('/list');
        }}
      >
        Speichern
      </button>
      {dialog}
    </>
  );
}

const open = (dirty: boolean) => {
  window.history.replaceState(null, '', '/form');
  render(
    <BrowserRouter>
      <Routes>
        <Route path="/form" element={<Form dirty={dirty} />} />
        <Route path="/list" element={<p>Artikelliste</p>} />
      </Routes>
    </BrowserRouter>
  );
};
const unload = () => {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
};

describe('leaving a form with unsaved changes (#465)', () => {
  beforeEach(() => window.history.replaceState(null, '', '/'));

  it('asks first, stays on cancel and leaves on confirmation', () => {
    open(true);
    fireEvent.click(screen.getByRole('link', { name: 'Liste' }));
    fireEvent.click(screen.getByRole('button', { name: 'Abbrechen' }));
    expect(screen.queryByText('Artikelliste')).toBeNull();
    fireEvent.click(screen.getByRole('link', { name: 'Liste' }));
    fireEvent.click(screen.getByRole('button', { name: 'Verlassen' }));
    expect(screen.getByText('Artikelliste')).toBeVisible();
    // Its listeners are gone with it
    expect(unload()).toBe(false);
  });

  it('asks on the back button and on closing the tab', () => {
    open(true);
    expect(unload()).toBe(true);
    act(() => void window.dispatchEvent(new PopStateEvent('popstate')));
    expect(screen.getByRole('alertdialog')).toBeVisible();
  });

  it('lets through what was saved or never changed', () => {
    open(true);
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(screen.getByText('Artikelliste')).toBeVisible();
  });

  it('does not ask without changes', () => {
    open(false);
    expect(unload()).toBe(false);
    fireEvent.click(screen.getByRole('link', { name: 'Liste' }));
    expect(screen.getByText('Artikelliste')).toBeVisible();
  });
});
