import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useMutation, useQuery } from '../../../lib/api/react';
import { getFunctionName } from '../../../lib/api/functions';
import { EditEventForm } from './EditEventForm';

const auth = vi.hoisted(() => ({ current: { isLoading: false, isAuthenticated: true } }));
const serverDraft = vi.hoisted(() => ({
  current: null as { draft: unknown; updatedAt: number } | null,
}));
vi.mock('../../../lib/api/react', () => ({
  useQuery: vi.fn(),
  useQueryResult: (ref: Parameters<typeof useQuery>[0]) => ({
    value: useQuery(ref, {}),
    loading: false,
  }),
  useMutation: vi.fn(),
  useApiClient: () => ({ upload }),
  useAuthState: () => auth.current,
}));

const upload = vi.hoisted(() => vi.fn(async () => 'file1'));
const createEvent = vi.fn().mockResolvedValue('event1');
const createLocationCategory = vi.fn().mockResolvedValue('loc1');
const saveEventDraft = vi.fn().mockResolvedValue(null);
const deleteEventDraft = vi.fn().mockResolvedValue(null);

// Radix checkboxes measure themselves; jsdom has no ResizeObserver
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

function RegisterStub() {
  const location = useLocation();
  return <p>Registrierung {location.search}</p>;
}

function renderWizard(url = '/events/new') {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/my-events" element={<p>Alle Basare</p>} />
        <Route path="/events/new" element={<EditEventForm />} />
        <Route path="/events/view/:eventId" element={<p>Event-Übersicht</p>} />
        <Route path="/register" element={<RegisterStub />} />
        <Route path="/login" element={<RegisterStub />} />
      </Routes>
    </MemoryRouter>
  );
}

const next = () => fireEvent.click(screen.getByRole('button', { name: 'Weiter' }));

describe('event creation wizard', () => {
  beforeEach(() => {
    createEvent.mockClear();
    createLocationCategory.mockClear();
    saveEventDraft.mockClear();
    deleteEventDraft.mockClear();
    upload.mockClear();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(new Blob(['cover'], { type: 'image/webp' })))
    );
    auth.current = { isLoading: false, isAuthenticated: true };
    serverDraft.current = null;
    localStorage.clear();
    vi.mocked(useQuery).mockImplementation(((ref: Parameters<typeof getFunctionName>[0]) => {
      const name = getFunctionName(ref);
      if (name === 'categories.getAllCategories')
        return [
          { _id: 'bikes', label: 'Fahrräder' },
          { _id: 'toys', label: 'Spielzeug' },
        ];
      if (name === 'events.getMyEvents') return [];
      if (name === 'events.getMyEventDraft') return serverDraft.current;
      if (name === 'featureFlags.get') return {};
      return undefined;
    }) as typeof useQuery);
    vi.mocked(useMutation).mockImplementation(((ref: Parameters<typeof getFunctionName>[0]) =>
      getFunctionName(ref) === 'events.createEvent'
        ? createEvent
        : getFunctionName(ref) === 'events.saveEventDraft'
          ? saveEventDraft
          : getFunctionName(ref) === 'events.deleteEventDraft'
            ? deleteEventDraft
            : getFunctionName(ref) === 'eventLocationCategories.createCategory'
              ? createLocationCategory
              : vi.fn().mockResolvedValue(null)) as unknown as typeof useMutation);
  });

  it('saves an incomplete bazaar for later and goes to the list with the draft', async () => {
    renderWizard();
    // Nothing to keep before a kind of bazaar is chosen
    expect(screen.queryByRole('button', { name: 'Später weitermachen' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Ohne Vorlage weiter' }));
    fireEvent.click(screen.getByRole('button', { name: 'Später weitermachen' }));

    await waitFor(() => expect(saveEventDraft).toHaveBeenCalledTimes(1));
    expect(saveEventDraft).toHaveBeenCalledWith({
      draft: expect.objectContaining({
        step: 1,
        // By name, or the number is read as one of the nine former steps
        stepId: 'basics',
        values: expect.objectContaining({ title: '', description: '' }),
      }),
    });
    expect(await screen.findByText('Alle Basare')).toBeInTheDocument();
    expect(createEvent).not.toHaveBeenCalled();
  });

  it('offers guests no server draft: their draft waits in the browser', () => {
    auth.current = { isLoading: false, isAuthenticated: false };
    renderWizard();
    fireEvent.click(screen.getByRole('button', { name: 'Ohne Vorlage weiter' }));
    expect(screen.queryByRole('button', { name: 'Später weitermachen' })).toBeNull();
  });

  it('continues the signed-in organizer’s saved draft where it was left', () => {
    serverDraft.current = {
      updatedAt: Date.now(),
      draft: { values: { title: 'Mein Entwurf' }, pendingLocationCategories: [], step: 1 },
    };
    renderWizard();

    expect(screen.getByText(/^Entwurf vom .+/)).toBeInTheDocument();
    expect(screen.getByLabelText('Titel des Basars *')).toHaveValue('Mein Entwurf');
  });

  it('prefers a newer guest draft over an older saved one', () => {
    localStorage.setItem(
      'bazarpro.eventDraft',
      JSON.stringify({
        values: { title: 'Vor der Anmeldung' },
        pendingLocationCategories: [],
        step: 1,
        savedAt: Date.now(),
      })
    );
    serverDraft.current = {
      updatedAt: Date.now() - 3600_000,
      draft: { values: { title: 'Alter Entwurf' }, pendingLocationCategories: [], step: 1 },
    };
    renderWizard();

    expect(screen.getByLabelText('Titel des Basars *')).toHaveValue('Vor der Anmeldung');
  });

  it('saves the continued draft without asking', async () => {
    serverDraft.current = {
      updatedAt: Date.now(),
      draft: { values: { title: 'Mein Entwurf' }, pendingLocationCategories: [], step: 1 },
    };
    renderWizard();
    fireEvent.click(screen.getByRole('button', { name: 'Später weitermachen' }));

    await waitFor(() => expect(saveEventDraft).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('warns before a new bazaar replaces the saved draft', async () => {
    serverDraft.current = {
      updatedAt: Date.now(),
      draft: { values: { title: 'Herbstbasar' }, pendingLocationCategories: [], step: 1 },
    };
    // From the landing page: a new bazaar of the picked kind, not the saved draft
    renderWizard('/events/new?type=kidsBazaar');
    fireEvent.click(await screen.findByRole('button', { name: 'Später weitermachen' }));

    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(/„Herbstbasar“/)).toBeInTheDocument();
    expect(saveEventDraft).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ersetzen und speichern' }));
    await waitFor(() => expect(saveEventDraft).toHaveBeenCalledTimes(1));
  });

  it('keeps the saved draft when the warning is cancelled', async () => {
    serverDraft.current = {
      updatedAt: Date.now(),
      draft: { values: { title: 'Herbstbasar' }, pendingLocationCategories: [], step: 1 },
    };
    renderWizard('/events/new?type=kidsBazaar');
    fireEvent.click(await screen.findByRole('button', { name: 'Später weitermachen' }));
    fireEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Abbrechen' })
    );

    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(saveEventDraft).not.toHaveBeenCalled();
  });

  it('asks before throwing a saved draft away', async () => {
    serverDraft.current = {
      updatedAt: Date.now(),
      draft: { values: { title: 'Mein Entwurf' }, pendingLocationCategories: [], step: 1 },
    };
    renderWizard();
    fireEvent.click(screen.getByRole('button', { name: 'Neu beginnen' }));
    expect(deleteEventDraft).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Neu beginnen' }));

    await waitFor(() => expect(deleteEventDraft).toHaveBeenCalledTimes(1));
    expect(screen.queryByText(/^Entwurf vom/)).toBeNull();
  });

  /** Fills the step "when and where": title, day and times, place and address. */
  const fillWhenAndWhere = (title: string) => {
    fireEvent.change(screen.getByLabelText('Titel des Basars *'), {
      target: { value: title },
    });
    fireEvent.change(document.getElementById('startDay')!, { target: { value: '2099-04-18' } });
    fireEvent.change(document.getElementById('startTime')!, { target: { value: '09:00' } });
    fireEvent.change(document.getElementById('endTime')!, { target: { value: '13:00' } });
    fireEvent.change(screen.getByLabelText('Veranstaltungsort *'), {
      target: { value: 'Münsterplatz' },
    });
    fireEvent.change(screen.getByLabelText('PLZ'), { target: { value: '89073' } });
    fireEvent.change(screen.getByLabelText('Ort'), { target: { value: 'Ulm' } });
  };

  /** Fills the step before the preview: description and contact. */
  const fillDescription = () => {
    fireEvent.change(document.getElementById('description')!, {
      target: { value: 'Von privat für privat' },
    });
    fireEvent.change(screen.getByLabelText('Kontaktdaten / Veranstalter-Info *'), {
      target: { value: 'KV Ulm, info@example.org' },
    });
  };

  it('creates a bike sale: date and place first, then the settings with previews', async () => {
    renderWizard();
    expect(screen.getByText('Schritt 1 von 6')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Fahrradbörse/ }));

    // When and where; Austrian postal codes have four digits
    expect(await screen.findByText('Wann und wo?')).toBeInTheDocument();
    fillWhenAndWhere('Fahrradbörse Ulm');
    fireEvent.change(screen.getByLabelText('Land'), { target: { value: 'AT' } });
    next();
    expect(await screen.findByText('Bitte eine gültige Postleitzahl eingeben')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Land'), { target: { value: 'DE' } });
    next();

    // Sale: the preview shows what buyers see of the switched-on features
    expect(await screen.findByText('Wie wird verkauft?')).toBeInTheDocument();
    expect(screen.getByText('VB · verhandelbar')).toBeInTheDocument();
    expect(screen.getByText('Preis vorschlagen')).toBeInTheDocument();
    expect(screen.queryByText(/−\d+ %/)).toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Artikel rabattieren' }));
    expect(await screen.findByText(/−\d+ %/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Artikel rabattieren' }));

    // Items on the same step, its preview once worked on: the bike category is preselected, the label is the large one with price
    expect(await screen.findByText('Artikel und Verkauf')).toBeInTheDocument();
    fireEvent.pointerDown(screen.getByText('Welche Artikel?'));
    expect(screen.getByText(/Großes Etikett/)).toBeInTheDocument();
    expect(screen.getByText('Erlaubt: Fahrräder')).toBeInTheDocument();
    next();

    // Fees: the preview works it out for one item
    expect(await screen.findByText('Gebühren und Anmeldung')).toBeInTheDocument();
    expect(screen.getByText('Ein Artikel für 140,00 €')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Provisionsgebühr (%)'), { target: { value: '20' } });
    expect((await screen.findAllByText('112,00 €')).length).toBeGreaterThan(0);

    expect(await screen.findByText('Wer darf mitmachen?')).toBeInTheDocument();
    next();
    expect(await screen.findByText('Beschreibung und Kontakt')).toBeInTheDocument();
    fillDescription();
    next();

    // The bazaar page as visitors will see it
    expect(await screen.findByText('So sieht dein Basar aus')).toBeInTheDocument();
    expect(screen.getAllByText('Fahrradbörse Ulm').length).toBeGreaterThan(0);
    expect(screen.getByText('Hollandrad, 28 Zoll')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Basar anlegen' }));

    await waitFor(() => expect(createEvent).toHaveBeenCalledTimes(1));
    expect(createEvent.mock.calls[0][0]).toMatchObject({
      title: 'Fahrradbörse Ulm',
      location: 'Münsterplatz',
      address: { street: '', postalCode: '89073', city: 'Ulm', country: 'DE' },
      commission: 20,
      categories: ['bikes'],
      contactInfo: 'KV Ulm, info@example.org',
      features: { priceOffers: true, minimumPrice: true, photosOptional: false },
    });
    // The new event opens right away
    expect(await screen.findByText('Event-Übersicht')).toBeInTheDocument();
  }, 20_000);

  it('starts with the template picked on the landing page, at the top of the page', async () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    renderWizard('/events/new?type=skiBazaar');
    // The template is applied and the wizard is on its second step; its name starts the title
    expect(await screen.findByText('Wann und wo?')).toBeInTheDocument();
    expect(screen.getByLabelText('Titel des Basars *')).toHaveValue('Skibasar');
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
    fillWhenAndWhere('Skibasar');
    next();
    expect(await screen.findByText('Wie wird verkauft?')).toBeInTheDocument();
    // What few need is folded, but open where the template uses it
    expect(screen.getByRole('button', { name: /^Mehr zum Verkauf/ })).toHaveAttribute(
      'aria-expanded',
      'true'
    );
    expect(screen.getByRole('checkbox', { name: /Verhandeln vor Ort/ })).toBeChecked();
    const items = screen.getByRole('button', { name: /^Mehr zu den Artikeln/ });
    expect(items).toHaveAttribute('aria-expanded', 'false');
    scrollTo.mockRestore();
  }, 20_000);

  it('lets visitors set up a bazaar and creates it right after the sign-up', async () => {
    auth.current = { isLoading: false, isAuthenticated: false };
    const view = renderWizard();
    fireEvent.click(screen.getByRole('button', { name: 'Ohne Vorlage weiter' }));

    expect(await screen.findByText('Wann und wo?')).toBeInTheDocument();
    // Pictures cannot wait in the browser until the account exists
    expect(screen.queryByText('Titelbild')).toBeNull();
    fillWhenAndWhere('Kinderbasar Kita');
    next();
    expect(await screen.findByText('Wie wird verkauft?')).toBeInTheDocument();
    expect(await screen.findByText('Artikel und Verkauf')).toBeInTheDocument();
    // Without a template every category is allowed; the organizer takes out bikes
    fireEvent.click(screen.getByText('Fahrräder'));
    next();
    expect(await screen.findByText('Gebühren und Anmeldung')).toBeInTheDocument();
    expect(await screen.findByText('Wer darf mitmachen?')).toBeInTheDocument();
    next();
    expect(await screen.findByText('Beschreibung und Kontakt')).toBeInTheDocument();
    fillDescription();
    fireEvent.change(screen.getByPlaceholderText('z. B. Reihe 1, Raum 23a'), {
      target: { value: 'Halle 2' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Zur Liste hinzufügen' }));
    next();
    expect(await screen.findByText('So sieht dein Basar aus')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Konto anlegen und Basar erstellen' }));

    expect(
      await screen.findByText('Registrierung ?redirect=%2Fevents%2Fnew%3Fdraft%3D1')
    ).toBeInTheDocument();
    expect(createEvent).not.toHaveBeenCalled();
    view.unmount();

    // Back from the sign-up: the bazaar is created without another click
    auth.current = { isLoading: false, isAuthenticated: true };
    renderWizard('/events/new?draft=1');
    // Restoring and checking the whole form takes a while on a busy CI runner
    await waitFor(() => expect(createEvent).toHaveBeenCalledTimes(1), { timeout: 5_000 });
    expect(createEvent.mock.calls[0][0]).toMatchObject({
      title: 'Kinderbasar Kita',
      location: 'Münsterplatz',
      categories: ['toys'],
      contactInfo: 'KV Ulm, info@example.org',
    });
    expect(createLocationCategory).toHaveBeenCalledWith({ eventId: 'event1', label: 'Halle 2' });
    expect(await screen.findByText('Event-Übersicht')).toBeInTheDocument();
    expect(localStorage.getItem('bazarpro.eventDraft')).toBeNull();
  }, 20_000);

  it('asks for the date first: discount start, drop-off and pickup follow it', async () => {
    renderWizard('/events/new?type=kidsBazaar');
    expect(await screen.findByText('Wann und wo?')).toBeInTheDocument();
    // Picking the day fills in the usual times
    fireEvent.change(document.getElementById('startDay')!, { target: { value: '2099-04-18' } });
    expect(document.getElementById('startTime')).toHaveValue('10:00');
    expect(document.getElementById('endTime')).toHaveValue('14:00');
    // A later start moves the end along
    fireEvent.change(document.getElementById('startTime')!, { target: { value: '09:00' } });
    expect(document.getElementById('endTime')).toHaveValue('13:00');
    fireEvent.change(screen.getByLabelText('Veranstaltungsort *'), {
      target: { value: 'Münsterplatz' },
    });

    next();

    // The discount start has to lie within the bazaar
    expect(await screen.findByText('Wie wird verkauft?')).toBeInTheDocument();
    const discountStart = document.getElementById('discountStartsAt') as HTMLInputElement;
    expect(discountStart).toBeEnabled();
    expect(discountStart.min).toBe('2099-04-18T09:00');
    fireEvent.change(discountStart, { target: { value: '2099-04-19T09:00' } });
    next();
    expect(
      await screen.findByText('Der Rabattbeginn muss innerhalb des Basars liegen')
    ).toBeInTheDocument();
    fireEvent.change(discountStart, { target: { value: '2099-04-18T12:00' } });
    expect(await screen.findByText('Artikel und Verkauf')).toBeInTheDocument();

    // Drop-off and pickup are suggested on the same day, folded below: only the times are left
    fireEvent.click(screen.getByRole('button', { name: /Abgabe und Abholung/ }));
    expect(document.getElementById('dropoffDay')).toHaveValue('2099-04-18');
    expect(document.getElementById('dropoffFrom')).toHaveValue('07:00');
    expect(document.getElementById('dropoffTo')).toHaveValue('08:30');
    expect(document.getElementById('pickupFrom')).toHaveValue('14:00');
    expect(document.getElementById('pickupTo')).toHaveValue('15:00');
    fireEvent.change(document.getElementById('pickupTo')!, { target: { value: '16:00' } });
    next();
    expect(await screen.findByText('Gebühren und Anmeldung')).toBeInTheDocument();
    expect(await screen.findByText('Wer darf mitmachen?')).toBeInTheDocument();
    next();
    expect(await screen.findByText('Beschreibung und Kontakt')).toBeInTheDocument();
    fillDescription();
    next();

    // The template's picture is preselected and uploaded with the new bazaar
    expect(await screen.findByText('So sieht dein Basar aus')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Vorlage „Teddybär“ wählen' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    // The summary leads back to the step of each fact
    fireEvent.click(screen.getByRole('button', { name: 'Abgabe bearbeiten' }));
    expect(await screen.findByText('Artikel und Verkauf')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Abgabe und Abholung/ })).toBeInTheDocument();
    next();
    expect(await screen.findByText('Gebühren und Anmeldung')).toBeInTheDocument();
    next();
    expect(await screen.findByText('Beschreibung und Kontakt')).toBeInTheDocument();
    next();
    expect(await screen.findByText('So sieht dein Basar aus')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Basar anlegen' }));
    await waitFor(() => expect(createEvent).toHaveBeenCalledTimes(1));
    expect(fetch).toHaveBeenCalledWith('/images/covers/kids.webp');
    expect(createEvent.mock.calls[0][0].features).not.toHaveProperty('cardPayments');
    expect(createEvent.mock.calls[0][0].features).not.toHaveProperty('bankTransfer');
    expect(createEvent.mock.calls[0][0].features).not.toHaveProperty('donations');
    expect(createEvent.mock.calls[0][0]).toMatchObject({
      coverImage: 'file1',
      startDate: new Date('2099-04-18T09:00').getTime(),
      endDate: new Date('2099-04-18T13:00').getTime(),
      features: { discounts: true, discountStartsAt: new Date('2099-04-18T12:00').getTime() },
      sellerLogistics: {
        dropoffStart: new Date('2099-04-18T07:00').getTime(),
        dropoffEnd: new Date('2099-04-18T08:30').getTime(),
        pickupStart: new Date('2099-04-18T14:00').getTime(),
        pickupEnd: new Date('2099-04-18T16:00').getTime(),
      },
    });
  }, 20_000);

  it('creates the bazaar without a picture when none is chosen or it cannot be loaded', async () => {
    vi.mocked(fetch).mockRejectedValue(new Error('offline'));
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    renderWizard();
    fireEvent.click(screen.getByRole('button', { name: 'Ohne Vorlage weiter' }));
    expect(await screen.findByText('Wann und wo?')).toBeInTheDocument();
    fillWhenAndWhere('Kinderbasar Kita');
    next();
    expect(await screen.findByText('Wie wird verkauft?')).toBeInTheDocument();
    expect(await screen.findByText('Artikel und Verkauf')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Spielzeug'));
    next();
    expect(await screen.findByText('Gebühren und Anmeldung')).toBeInTheDocument();
    expect(await screen.findByText('Wer darf mitmachen?')).toBeInTheDocument();
    next();
    expect(await screen.findByText('Beschreibung und Kontakt')).toBeInTheDocument();
    fillDescription();
    next();
    expect(await screen.findByText('So sieht dein Basar aus')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Basar anlegen' }));
    await waitFor(() => expect(createEvent).toHaveBeenCalledTimes(1));
    expect(createEvent.mock.calls[0][0].coverImage).toBeUndefined();
    consoleError.mockRestore();
  }, 20_000);

  const storeDraft = (extra: Record<string, unknown>) =>
    localStorage.setItem(
      'bazarpro.eventDraft',
      JSON.stringify({
        values: { title: 'Alter Entwurf', coverTemplate: 'market' },
        pendingLocationCategories: [],
        savedAt: Date.now(),
        ...extra,
      })
    );

  it('comes back to the step of the draft and can start over', async () => {
    auth.current = { isLoading: false, isAuthenticated: false };
    storeDraft({ step: 2 });
    renderWizard();
    expect(await screen.findByText('Wie wird verkauft?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Neu beginnen' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Neu beginnen' }));
    await waitFor(() => expect(localStorage.getItem('bazarpro.eventDraft')).toBeNull());
    expect(screen.queryByText('Wie wird verkauft?')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Neu beginnen' })).toBeNull();
  }, 20_000);

  it('takes the kind picked on the landing page over an older draft', async () => {
    auth.current = { isLoading: false, isAuthenticated: false };
    storeDraft({ step: 8 });
    renderWizard('/events/new?type=kidsBazaar');
    expect(await screen.findByText('Wann und wo?')).toBeInTheDocument();
    expect(localStorage.getItem('bazarpro.eventDraft')).toBeNull();
  }, 20_000);

  it('does not create an unfinished draft by itself', async () => {
    storeDraft({ step: 8 });
    renderWizard('/events/new?draft=1');
    expect(await screen.findByRole('button', { name: 'Neu beginnen' })).toBeInTheDocument();
    expect(createEvent).not.toHaveBeenCalled();
  }, 20_000);

  it('keeps a removed cover removed in the draft', async () => {
    auth.current = { isLoading: false, isAuthenticated: false };
    storeDraft({ values: { title: 'Basar', coverTemplate: 'ski' } });
    renderWizard();
    const chosen = await screen.findByRole('button', { name: 'Vorlage „Skipiste“ wählen' });
    fireEvent.click(chosen);
    expect(chosen).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(screen.getAllByRole('button', { name: 'Anmelden und hochladen' })[0]);
    expect(await screen.findByText(/^Registrierung/)).toBeInTheDocument();
    expect(
      JSON.parse(localStorage.getItem('bazarpro.eventDraft')!).values.coverTemplate
    ).toBeNull();
  }, 20_000);

  it('lets visitors pick a template, but own pictures need the login', async () => {
    auth.current = { isLoading: false, isAuthenticated: false };
    localStorage.setItem(
      'bazarpro.eventDraft',
      JSON.stringify({
        values: { title: 'Basar', coverTemplate: 'market' },
        pendingLocationCategories: [],
        savedAt: Date.now(),
      })
    );
    renderWizard();
    expect(await screen.findByText('So sieht dein Basar aus')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Vorlage „Skipiste“ wählen' }));
    expect(screen.getByRole('button', { name: 'Vorlage „Skipiste“ wählen' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    // One button for the own cover and the site plan
    fireEvent.click(screen.getByRole('button', { name: 'Anmelden und hochladen' }));
    expect(await screen.findByText('Registrierung ?redirect=%2Fevents%2Fnew')).toBeInTheDocument();
    // The choice waits in the draft for the way back
    expect(JSON.parse(localStorage.getItem('bazarpro.eventDraft')!).values.coverTemplate).toBe(
      'ski'
    );
  }, 20_000);
});
