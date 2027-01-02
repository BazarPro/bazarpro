import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'sonner';
import { useMutation, useQuery } from '../../../lib/api/react';
import { getFunctionName } from '../../../lib/api/functions';
import { EditEventForm } from './EditEventForm';

vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
    info: vi.fn(),
  }),
}));

// The whole form with all its fields, several times: slow on a busy machine
vi.setConfig({ testTimeout: 40_000 });

vi.mock('../../../lib/imageProcessing', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../lib/imageProcessing')>()),
  normalizeImageForUpload: async (file: File) => file,
}));

vi.mock('../../../lib/api/react', () => ({
  useQuery: vi.fn(),
  useQueryResult: (ref: Parameters<typeof useQuery>[0]) => ({
    value: useQuery(ref, {}),
    loading: false,
  }),
  useMutation: vi.fn(),
  useApiClient: () => ({
    upload: async () => 'saved-image',
    documentUrl: (id: string) => `/api/documents/${id}`,
  }),
  useAuthState: () => ({ isLoading: false, isAuthenticated: true }),
}));

// Radix checkboxes measure themselves; jsdom has no ResizeObserver
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

const HOUR = 60 * 60 * 1000;
const editEvent = vi.fn().mockResolvedValue(undefined);
const createEvent = vi.fn().mockResolvedValue('event2');

function storedEvent(startDate: number) {
  return {
    _id: 'event1',
    title: 'Fahrradbörse',
    description: 'Gebrauchte Räder aus der Region',
    location: 'Bürgerhalle',
    startDate,
    endDate: startDate + 4 * HOUR,
    categories: ['bikes'],
    services: [],
    contactInfo: 'Verein, info@example.org',
    commission: 15,
    visibility: 'logged-in',
    accessCode: '',
    vendorLimit: undefined as number | undefined,
    features: {
      discounts: true,
      maxDiscountPercent: 30,
      intakeFee: 2,
      maxItemsPerSeller: 10,
      maxItemsPerCategory: undefined as Record<string, number> | undefined,
    },
    welcomeText: 'Bitte Schloss mitbringen',
    welcomeInReminders: true,
    sellerLogistics: {},
    coverImageUrl: null,
    eventMapImageUrl: null,
  };
}

interface Setup {
  event?: ReturnType<typeof storedEvent> | null;
  feeLocked?: boolean;
  flags?: Record<string, boolean>;
  admin?: boolean;
}

function mockBackend({ event, feeLocked = false, flags = {}, admin = false }: Setup) {
  vi.mocked(useQuery).mockImplementation(((ref: Parameters<typeof getFunctionName>[0]) => {
    const name = getFunctionName(ref);
    if (name === 'categories.getAllCategories')
      return [
        { _id: 'bikes', label: 'Fahrräder' },
        { _id: 'toys', label: 'Spielzeug' },
      ];
    if (name === 'events.getEvent') return event;
    if (name === 'events.getMyEvents') return [];
    if (name === 'events.getMyEventDraft') return null;
    if (name === 'events.getFeeLock') return { locked: feeLocked };
    if (name === 'eventLocationCategories.listForEvent') return [];
    if (name === 'featureFlags.get') return flags;
    if (name === 'users.viewer') return { systemRole: admin ? 'admin' : 'user' };
    return undefined;
  }) as typeof useQuery);
  vi.mocked(useMutation).mockImplementation(((ref: Parameters<typeof getFunctionName>[0]) => {
    const name = getFunctionName(ref);
    if (name === 'events.editEvent') return editEvent;
    if (name === 'events.createEvent') return createEvent;
    return vi.fn();
  }) as unknown as typeof useMutation);
}

function renderAt(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/events/new" element={<EditEventForm />} />
        <Route path="/events/edit/:eventId" element={<EditEventForm />} />
        <Route path="/events/view/:eventId" element={<p>Event-Dashboard</p>} />
      </Routes>
    </MemoryRouter>
  );
}

beforeEach(() => {
  editEvent.mockClear();
  createEvent.mockClear();
  // The wizard keeps every change as draft in the browser; each test starts afresh
  localStorage.clear();
});

describe('further dates (#422)', () => {
  const openLogistics = () => {
    mockBackend({ event: storedEvent(new Date('2099-10-10T10:00').getTime()) });
    renderAt('/events/edit/event1?tab=logistics');
  };

  it('are saved with label, times and place, and removed again', async () => {
    openLogistics();
    fireEvent.click(await screen.findByText('Termin hinzufügen'));
    fireEvent.change(screen.getByLabelText('Was findet statt?'), {
      target: { value: 'Zweiter Abgabetag' },
    });
    const range = within(screen.getByLabelText('Was findet statt?').closest('li')!);
    fireEvent.change(range.getByLabelText('Von'), { target: { value: '16:00' } });
    fireEvent.change(range.getByLabelText('Bis'), { target: { value: '18:00' } });
    fireEvent.change(screen.getByLabelText('Ort (optional)'), { target: { value: 'Keller' } });
    fireEvent.click(screen.getByText('Speichern'));
    await waitFor(() => expect(editEvent).toHaveBeenCalled());
    expect(editEvent.mock.calls[0][0].features.extraDates).toEqual([
      {
        label: 'Zweiter Abgabetag',
        start: new Date('2099-10-10T16:00').getTime(),
        end: new Date('2099-10-10T18:00').getTime(),
        place: 'Keller',
      },
    ]);
    fireEvent.click(screen.getByLabelText('Zweiter Abgabetag entfernen'));
    expect(screen.queryByLabelText('Was findet statt?')).toBeNull();
  });

  it('explain what is wrong and are not saved then', async () => {
    openLogistics();
    fireEvent.click(await screen.findByText('Termin hinzufügen'));
    const range = within(screen.getByLabelText('Was findet statt?').closest('li')!);
    fireEvent.change(range.getByLabelText('Von'), { target: { value: '18:00' } });
    fireEvent.change(range.getByLabelText('Bis'), { target: { value: '16:00' } });
    fireEvent.click(screen.getByText('Speichern'));
    expect(await screen.findByText('Gib dem Termin einen Namen.')).toBeInTheDocument();
    expect(screen.getByText('Das Ende muss nach dem Beginn liegen.')).toBeInTheDocument();
    expect(editEvent).not.toHaveBeenCalled();
  });
});

describe('reservations of a moved bazaar (#430)', () => {
  const at = (time: string) => new Date(time).getTime();
  it('follow it without typing their times again; those begun stay open', async () => {
    const event = storedEvent(at('2099-10-10T10:00'));
    const began = at('2020-01-01T08:00');
    const features = {
      reservations: true,
      reservationsStartAt: began,
      reservationsEndAt: at('2099-10-09T18:00'),
      reservationsPickupUntil: at('2099-10-10T12:00'),
    };
    mockBackend({ event: { ...event, features: { ...event.features, ...features } } });
    renderAt('/events/edit/event1');
    await screen.findByRole('tab', { name: 'Termin & Ort' });
    const day = document.getElementById('startDay')!;
    await waitFor(() => expect(day).toHaveValue('2099-10-10'));
    // Later and then earlier than at first: compared with the last date each time
    fireEvent.change(day, { target: { value: '2099-10-17' } });
    fireEvent.change(day, { target: { value: '2099-10-03' } });
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(editEvent).toHaveBeenCalledTimes(1));
    const saved = editEvent.mock.calls[0][0];
    expect(saved.startDate).toBe(at('2099-10-03T10:00'));
    expect(saved.features).toMatchObject({
      reservationsStartAt: began,
      reservationsEndAt: at('2099-10-02T18:00'),
      reservationsPickupUntil: at('2099-10-03T12:00'),
    });
    // The other times of a bazaar that is set up stay as they are
    expect(saved.sellerLogistics.dropoffStart).toBeUndefined();
  });
});

describe('reservations that end before the drop-off (#463)', () => {
  const at = (time: string) => new Date(time).getTime();
  const openWith = (reservationsEndAt: number) => {
    const event = storedEvent(at('2099-10-10T10:00'));
    mockBackend({
      event: {
        ...event,
        features: Object.assign(event.features, {
          publicCatalog: true,
          reservations: true,
          reservationsEndAt,
        }),
        sellerLogistics: Object.assign(event.sellerLogistics, {
          dropoffStart: at('2099-10-10T07:00'),
          dropoffEnd: at('2099-10-10T08:30'),
        }),
      },
    });
    renderAt('/events/edit/event1?tab=sale');
  };

  it('are named below the times and once more when saving', async () => {
    openWith(at('2099-10-09T18:00'));
    expect(await screen.findByText('So kann niemand etwas reservieren')).toBeInTheDocument();
    const end = document.getElementById('reservationsPickupUntil')!;
    fireEvent.change(end, { target: { value: '2099-10-10T12:00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(editEvent).toHaveBeenCalledTimes(1));
    expect(toast.warning).toHaveBeenCalledWith(
      'So kann niemand etwas reservieren',
      expect.objectContaining({ description: expect.stringContaining('die Abgabe beginnt erst') })
    );
  });

  it('are fine once they end after the drop-off began', async () => {
    openWith(at('2099-10-09T18:00'));
    await screen.findByText('So kann niemand etwas reservieren');
    fireEvent.change(document.getElementById('reservationsEndAt')!, {
      target: { value: '2099-10-10T09:00' },
    });
    await waitFor(() =>
      expect(screen.queryByText('So kann niemand etwas reservieren')).not.toBeInTheDocument()
    );
  });
});

describe('editing an event', () => {
  it('keeps a vendor limit that is not changed', async () => {
    mockBackend({ event: { ...storedEvent(Date.now() + 24 * HOUR), vendorLimit: 50 } });
    renderAt('/events/edit/event1');
    const limit = await screen.findByLabelText('Teilnehmerlimit für Verkäufer (optional)');
    await waitFor(() => expect(limit).toHaveValue(50));

    // Saving needs a change: another field than the limit
    fireEvent.change(screen.getByLabelText('Titel des Basars *'), {
      target: { value: 'Neuer Titel' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(editEvent).toHaveBeenCalledTimes(1));
    expect(editEvent.mock.calls[0][0]).toMatchObject({ vendorLimit: 50 });
    expect(editEvent.mock.calls[0][0].clearVendorLimit).toBeUndefined();
  });

  it('stays on the same tab after saving, with everything saved', async () => {
    mockBackend({ event: storedEvent(Date.now() + 24 * HOUR) });
    renderAt('/events/edit/event1?tab=fees');
    const commission = await screen.findByLabelText(/Provision/);
    await waitFor(() => expect(commission).toHaveValue('15'));
    fireEvent.change(commission, { target: { value: '12' } });
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));

    expect(await screen.findByTestId('form-saved')).toBeInTheDocument();
    expect(editEvent).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Event-Dashboard')).not.toBeInTheDocument();
    // Not back to the old value while the saved bazaar is on its way
    expect(commission).toHaveValue('12');
    // Nothing left to save: no button that does nothing
    expect(screen.queryByRole('button', { name: 'Speichern' })).toBeNull();
  });

  it('clears both local image previews after saving in place', async () => {
    mockBackend({ event: storedEvent(Date.now() + 24 * HOUR) });
    renderAt('/events/edit/event1');
    await screen.findByLabelText('Titel des Basars *');
    // The pictures, not the documents below them
    const inputs = document.querySelectorAll('input[type="file"][accept^="image/"]');
    expect(inputs).toHaveLength(2);
    const preview = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:preview');
    try {
      for (const [index, input] of Array.from(inputs).entries()) {
        const file = new File(['image'], `image-${index}.jpg`, { type: 'image/jpeg' });
        fireEvent.change(input, { target: { files: [file] } });
        await screen.findByAltText(`Preview ${file.name}`);
      }
      fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
      await screen.findByTestId('form-saved');
      expect(editEvent.mock.calls[0][0]).toMatchObject({
        coverImage: 'saved-image',
        eventMapImage: 'saved-image',
      });
      expect(screen.queryAllByAltText(/^Preview /)).toHaveLength(0);
    } finally {
      preview.mockRestore();
    }
  });

  it('sends the documents only when they changed', async () => {
    const documents = [
      { _id: 'd1', title: 'Flyer', contentType: 'application/pdf', size: 2048 },
      { _id: 'd2', title: 'Regeln', contentType: 'application/pdf', size: 2048 },
    ];
    mockBackend({
      event: Object.assign(storedEvent(Date.now() + 24 * HOUR), { documents }),
    });
    renderAt('/events/edit/event1');
    // Who sees them, as the visibility is chosen
    expect(
      await screen.findByText(/^Alle, die bei .* angemeldet sind, können diese Dateien sehen/)
    ).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Titel des Basars *'), {
      target: { value: 'Neuer Titel' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(editEvent).toHaveBeenCalledTimes(1));
    expect(editEvent.mock.calls[0][0]).not.toHaveProperty('documents');

    const title = screen.getByLabelText('Titel der Datei 1');
    fireEvent.change(title, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(title).toHaveAttribute('aria-invalid', 'true'));
    expect(editEvent).toHaveBeenCalledTimes(1);

    fireEvent.change(title, { target: { value: 'Plakat' } });
    fireEvent.click(screen.getByRole('button', { name: '„Regeln“ nach oben' }));
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(editEvent).toHaveBeenCalledTimes(2));
    expect(editEvent.mock.calls[1][0].documents).toEqual([
      { documentId: 'd2', title: 'Regeln' },
      { documentId: 'd1', title: 'Plakat' },
    ]);
  });

  it('removes the vendor limit when the field is emptied', async () => {
    mockBackend({ event: { ...storedEvent(Date.now() + 24 * HOUR), vendorLimit: 50 } });
    renderAt('/events/edit/event1');
    const limit = await screen.findByLabelText('Teilnehmerlimit für Verkäufer (optional)');
    await waitFor(() => expect(limit).toHaveValue(50));

    fireEvent.change(limit, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(editEvent).toHaveBeenCalledTimes(1));
    expect(editEvent.mock.calls[0][0].clearVendorLimit).toBe(true);
    expect(editEvent.mock.calls[0][0].vendorLimit).toBeUndefined();
  });

  it('shows the full form with the stored values and saves the changes', async () => {
    mockBackend({ event: storedEvent(Date.now() + 24 * HOUR) });
    renderAt('/events/edit/event1');

    expect(screen.getByRole('heading', { name: 'Einstellungen' })).toBeInTheDocument();
    expect(screen.queryByText(/Schritt \d von/)).not.toBeInTheDocument();
    const title = await screen.findByLabelText('Titel des Basars *');
    await waitFor(() => expect(title).toHaveValue('Fahrradbörse'));
    fireEvent.change(title, { target: { value: 'Fahrradbörse im Frühjahr' } });
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));

    await waitFor(() => expect(editEvent).toHaveBeenCalledTimes(1));
    expect(editEvent.mock.calls[0][0]).toMatchObject({
      id: 'event1',
      title: 'Fahrradbörse im Frühjahr',
      accessCode: '',
      commission: 15,
      categories: ['bikes'],
      features: { intakeFee: 2, maxItemsPerSeller: 10, maxDiscountPercent: 30 },
      welcomeText: 'Bitte Schloss mitbringen',
      welcomeInReminders: true,
    });
    expect(await screen.findByTestId('form-saved')).toBeInTheDocument();
  });

  it('saves a text to the sellers over the limit as long as it is not changed', async () => {
    const event = { ...storedEvent(Date.now() + 24 * HOUR), welcomeText: 'a'.repeat(2302) };
    mockBackend({ event });
    renderAt('/events/edit/event1');
    const title = await screen.findByDisplayValue('Fahrradbörse');
    fireEvent.change(title, { target: { value: 'Fahrradbörse im Frühjahr' } });
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(editEvent).toHaveBeenCalledTimes(1));
    expect(editEvent.mock.calls[0][0].welcomeText).toHaveLength(2302);
  });

  it('refuses a changed text to the sellers over the limit', async () => {
    const event = { ...storedEvent(Date.now() + 24 * HOUR), welcomeText: 'a'.repeat(2302) };
    mockBackend({ event });
    renderAt('/events/edit/event1?tab=logistics');
    const text = await screen.findByDisplayValue('a'.repeat(2302));
    fireEvent.change(text, { target: { value: 'a'.repeat(2301) } });
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(
      await screen.findByText('Der Willkommenstext darf höchstens 2000 Zeichen lang sein.')
    ).toBeInTheDocument();
    expect(editEvent).not.toHaveBeenCalled();
  });

  it('keeps the fees sellers registered with: they may only go down', async () => {
    mockBackend({ event: storedEvent(Date.now() + 24 * HOUR), feeLocked: true });
    renderAt('/events/edit/event1');
    const commission = await screen.findByLabelText(/Provision/);
    await waitFor(() => expect(commission).toHaveValue('15'));
    fireEvent.change(commission, { target: { value: '25' } });
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));

    expect(
      await screen.findByText('Verkäufer sind angemeldet: höchstens 15 %')
    ).toBeInTheDocument();
    expect(editEvent).not.toHaveBeenCalled();
    // The error is in the tab of the fees: it opens and is marked
    const fees = screen.getByRole('tab', { name: /Gebühren/ });
    await waitFor(() => expect(fees).toHaveAttribute('aria-selected', 'true'));
    expect(fees).toHaveAccessibleName(/Bitte prüfe/);
  });

  it('says in plain words that a commission of 999 % is too much (#495)', async () => {
    mockBackend({ event: storedEvent(Date.now() + 24 * HOUR) });
    renderAt('/events/edit/event1?tab=fees');
    fireEvent.change(await screen.findByLabelText('Provisionsgebühr (%)'), {
      target: { value: '999' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(await screen.findByText('Höchstens 100 %')).toBeInTheDocument();
    expect(editEvent).not.toHaveBeenCalled();
  });

  it('saves the least commission (#362)', async () => {
    const event = storedEvent(Date.now() + 24 * HOUR);
    mockBackend({
      event: { ...event, features: { ...event.features, minCommission: 1 } as never },
    });
    renderAt('/events/edit/event1?tab=fees');
    const least = await screen.findByLabelText(/^Mindestprovision in/);
    await waitFor(() => expect(least).toHaveValue('1'));
    fireEvent.change(least, { target: { value: '0.5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(editEvent).toHaveBeenCalledTimes(1));
    expect(editEvent.mock.calls[0][0].features.minCommission).toBe(0.5);
  });

  it('sends null for no least commission, so the backend clears a stored one (#362)', async () => {
    const event = storedEvent(Date.now() + 24 * HOUR);
    mockBackend({
      event: { ...event, features: { ...event.features, minCommission: 1 } as never },
    });
    renderAt('/events/edit/event1?tab=fees');
    const least = await screen.findByLabelText(/^Mindestprovision in/);
    await waitFor(() => expect(least).toHaveValue('1'));
    fireEvent.change(least, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(editEvent).toHaveBeenCalledTimes(1));
    expect(editEvent.mock.calls[0][0].features.minCommission).toBeNull();
  });

  it('adds no least commission once sellers are registered (#362)', async () => {
    mockBackend({ event: storedEvent(Date.now() + 24 * HOUR), feeLocked: true });
    renderAt('/events/edit/event1?tab=fees');
    const least = await screen.findByLabelText(/^Mindestprovision in/);
    fireEvent.change(least, { target: { value: '0.5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(
      await screen.findByText('Verkäufer sind angemeldet: höchstens 0,00 €')
    ).toBeInTheDocument();
    expect(editEvent).not.toHaveBeenCalled();
  });

  it('saves limits for single categories, an empty field is none (#426)', async () => {
    const event = storedEvent(Date.now() + 24 * HOUR);
    mockBackend({
      event: { ...event, features: { ...event.features, maxItemsPerCategory: { bikes: 5 } } },
    });
    renderAt('/events/edit/event1?tab=items');
    const limits = await screen.findByRole('button', { name: /^Grenzen für einzelne Kategorien/ });
    // Folded, with what is set
    expect(limits).toHaveAttribute('aria-expanded', 'false');
    await waitFor(() => expect(limits).toHaveTextContent('1 Grenze'));
    fireEvent.click(limits);
    // Toys are not accepted here
    expect(screen.queryByLabelText('Höchstzahl für Spielzeug')).not.toBeInTheDocument();
    const bikes = screen.getByLabelText('Höchstzahl für Fahrräder');
    expect(bikes).toHaveValue(5);
    fireEvent.change(bikes, { target: { value: '8' } });
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(editEvent).toHaveBeenCalledTimes(1));
    expect(editEvent.mock.calls[0][0].features.maxItemsPerCategory).toEqual({ bikes: 8 });

    fireEvent.change(bikes, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(editEvent).toHaveBeenCalledTimes(2));
    expect(editEvent.mock.calls[1][0].features.maxItemsPerCategory).toEqual({});
  });

  it('only raises a category limit once sellers are registered (#426)', async () => {
    const event = storedEvent(Date.now() + 24 * HOUR);
    mockBackend({
      event: {
        ...event,
        categories: ['bikes', 'toys'],
        features: { ...event.features, maxItemsPerCategory: { bikes: 5 } },
      },
      feeLocked: true,
    });
    renderAt('/events/edit/event1?tab=items');
    fireEvent.click(
      await screen.findByRole('button', { name: /^Grenzen für einzelne Kategorien/ })
    );
    const bikes = await screen.findByLabelText('Höchstzahl für Fahrräder');
    expect(screen.queryByLabelText('Höchstzahl für Spielzeug')).not.toBeInTheDocument();
    fireEvent.change(bikes, { target: { value: '4' } });
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(bikes).toHaveAttribute('aria-invalid', 'true'));
    expect(editEvent).not.toHaveBeenCalled();
  });

  it('rejects a start at the end of drop-off, even without an explicit seller deadline', async () => {
    const event = storedEvent(new Date('2099-04-18T10:00').getTime());
    Object.assign(event.sellerLogistics, {
      dropoffStart: new Date('2099-04-17T17:00').getTime(),
      dropoffEnd: new Date('2099-04-17T18:00').getTime(),
    });
    mockBackend({ event });
    renderAt('/events/edit/event1?tab=registration');
    await screen.findByRole('tab', { name: 'Mitmachen' });
    fireEvent.change(document.getElementById('registrationStartsAt')!, {
      target: { value: '2099-04-17T18:00' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(await screen.findByText(/Die Verkäuferanmeldung muss vor/)).toBeVisible();
    expect(editEvent).not.toHaveBeenCalled();
  });

  it('shows one tab at a time; the address opens one', async () => {
    mockBackend({ event: storedEvent(Date.now() + 24 * HOUR) });
    renderAt('/events/edit/event1?tab=registration');
    const tab = await screen.findByRole('tab', { name: 'Mitmachen' });
    expect(tab).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel')).toHaveTextContent('Angebotssichtbarkeit');

    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Termin & Ort' }));
    expect(screen.getByRole('tabpanel')).toHaveTextContent('Titel des Basars');
  });

  it('says what is locked while the event runs', async () => {
    mockBackend({ event: storedEvent(Date.now() - HOUR) });
    renderAt('/events/edit/event1');
    expect(await screen.findByText(/Der Basar läuft:/)).toBeInTheDocument();
    // The date is marked as locked, not only greyed out
    expect(screen.getAllByText('Gesperrt').length).toBeGreaterThan(0);
    expect(screen.getByLabelText('Beginn')).toHaveAttribute('readonly');
  });

  it('lets the platform admin change what is locked for organizers', async () => {
    mockBackend({ event: storedEvent(Date.now() - HOUR), feeLocked: true, admin: true });
    renderAt('/events/edit/event1');
    expect(await screen.findByText(/Du bist Admin/)).toBeInTheDocument();
    expect(screen.queryByText(/Der Basar läuft:/)).not.toBeInTheDocument();
    expect(screen.getByLabelText('Beginn')).not.toHaveAttribute('readonly');
    const commission = screen.getByLabelText(/Provision/);
    await waitFor(() => expect(commission).toHaveValue('15'));
    fireEvent.change(commission, { target: { value: '25' } });
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));

    await waitFor(() => expect(editEvent).toHaveBeenCalledTimes(1));
    expect(editEvent.mock.calls[0][0]).toMatchObject({ commission: 25 });
  });

  it('tells when the event does not exist', () => {
    mockBackend({ event: null });
    renderAt('/events/edit/missing');
    expect(screen.getByText('Basar nicht gefunden')).toBeInTheDocument();
  });
});

describe('creation wizard', () => {
  const next = () => fireEvent.click(screen.getByRole('button', { name: 'Weiter' }));
  /** Date and place, the second step; the times as "HH:mm" on 18 April 2099. */
  const fillBasics = (start: string, end: string) => {
    fireEvent.change(screen.getByLabelText('Titel des Basars *'), {
      target: { value: 'Kinderbasar' },
    });
    fireEvent.change(screen.getByLabelText('Veranstaltungsort *'), {
      target: { value: 'Turnhalle' },
    });
    fireEvent.change(document.getElementById('startDay')!, { target: { value: '2099-04-18' } });
    fireEvent.change(document.getElementById('startTime')!, { target: { value: start } });
    fireEvent.change(document.getElementById('endTime')!, { target: { value: end } });
  };
  const fillDescription = () => {
    fireEvent.change(document.getElementById('description')!, {
      target: { value: 'Kleidung und Spielzeug für Kinder' },
    });
    fireEvent.change(screen.getByLabelText('Kontaktdaten / Veranstalter-Info *'), {
      target: { value: 'Elternbeirat' },
    });
  };

  it('does not move on with an end before the start, and goes back', async () => {
    mockBackend({});
    renderAt('/events/new');
    fireEvent.click(screen.getByRole('button', { name: /^Kinderbasar/ }));
    expect(await screen.findByText('Wann und wo?')).toBeInTheDocument();

    fillBasics('13:00', '09:00');
    next();
    expect(await screen.findByText('Enddatum muss nach dem Startdatum liegen')).toBeInTheDocument();
    expect(screen.getByText('Schritt 2 von 6')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Zurück' }));
    expect(await screen.findByText('Schritt 1 von 6')).toBeInTheDocument();
  });

  it('a children’s bazaar preselects its categories and small labels', async () => {
    mockBackend({});
    renderAt('/events/new');
    fireEvent.click(screen.getByRole('button', { name: /^Kinderbasar/ }));
    expect(await screen.findByText('Wann und wo?')).toBeInTheDocument();
    fillBasics('09:00', '13:00');
    next();
    await screen.findByText('Schritt 3 von 6');
    expect(await screen.findByText('Artikel und Verkauf')).toBeInTheDocument();
    expect(screen.getByLabelText(/Etiketten/)).toHaveValue('small');
    for (const step of [4, 5]) {
      next();
      await screen.findByText(`Schritt ${step} von 6`);
    }
    fillDescription();
    next();
    // The last step shows the bazaar page
    expect(await screen.findByText('So sieht dein Basar aus')).toBeInTheDocument();
    expect(screen.getByText('bazarpro.de/basar')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Basar anlegen' }));
    await waitFor(() => expect(createEvent).toHaveBeenCalledTimes(1));
    expect(createEvent.mock.calls[0][0]).toMatchObject({
      commission: 15,
      categories: ['toys'],
      contactInfo: 'Elternbeirat',
      features: { labelFormat: 'small', photosOptional: true, maxItemsPerSeller: 50 },
    });
  });

  it('Enter in a field moves to the next step instead of creating the event', async () => {
    mockBackend({});
    renderAt('/events/new');
    fireEvent.click(screen.getByRole('button', { name: /^Kinderbasar/ }));
    expect(await screen.findByText('Wann und wo?')).toBeInTheDocument();
    fillBasics('09:00', '13:00');
    fireEvent.submit(screen.getByLabelText('Veranstaltungsort *').closest('form')!);
    expect(await screen.findByText('Schritt 3 von 6')).toBeInTheDocument();
    expect(createEvent).not.toHaveBeenCalled();
  });

  it('shows that creating is switched off', () => {
    mockBackend({ flags: { is_event_creation_enabled: false } });
    renderAt('/events/new');
    expect(
      screen.getByText('Die Erstellung neuer Basare ist derzeit deaktiviert.')
    ).toBeInTheDocument();
  });
});
