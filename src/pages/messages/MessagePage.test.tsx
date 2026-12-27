import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { useQuery } from '../../lib/api/react';
import { MessagePage } from './MessagePage';

vi.mock('../../context/UserRoleContext', () => ({ useUserRole: () => ({ role: null }) }));
vi.mock('../../lib/api/react', () => ({
  useAuthState: () => ({ isLoading: false, isAuthenticated: true }),
  useQuery: vi.fn(),
  useApiClient: () => ({ documentUrl: (id: string) => `/api/documents/${id}` }),
}));

function renderPage(message: unknown) {
  vi.mocked(useQuery).mockReturnValue(message as ReturnType<typeof useQuery>);
  render(
    <MemoryRouter initialEntries={['/messages/m1']}>
      <Routes>
        <Route path="/messages/:messageId" element={<MessagePage />} />
      </Routes>
    </MemoryRouter>
  );
}

describe('MessagePage', () => {
  it('shows the message of the mail with its files and leads to the bazaar', async () => {
    renderPage({
      _id: 'm1',
      eventId: 'e1',
      eventTitle: 'Kinderbasar',
      subject: 'Lageplan',
      body: 'Hier ist der Plan.',
      important: false,
      createdAt: 0,
      attachments: [{ _id: 'd1', title: 'Plan', contentType: 'application/pdf', size: 2048 }],
    });
    expect(screen.getAllByText('Kinderbasar')).not.toHaveLength(0);
    expect(await screen.findByRole('link', { name: /^Plan/ })).toHaveAttribute(
      'href',
      '/api/documents/d1'
    );
    expect(screen.getByRole('link', { name: 'Zum Basar' })).toHaveAttribute(
      'href',
      '/my-bazaars/e1'
    );
  });

  it('tells somebody else to use the account of the mail', () => {
    renderPage(null);
    expect(screen.getByText(/Melde dich mit dem Konto an/)).toBeInTheDocument();
  });
});
