import { afterEach, describe, expect, it, vi } from 'vitest';
import { jsPDF } from 'jspdf';
import i18n from '../i18n';
import type { SettlementExport, SettlementSale, SettlementSeller } from './api/types';
import {
  buildSettlementPdf,
  downloadSettlementCsv,
  downloadSettlementPdf,
  SALE_COLUMNS,
  sellerColumns,
  saleHeaders,
  saleRows,
  salesCsv,
  sellerHeaders,
  sellerRows,
  sellersCsv,
} from './settlementExport';

const save = vi.hoisted(() => vi.fn());
// save() is set per document, so it is replaced in the constructor
vi.mock('jspdf', async (importOriginal) => {
  const original = await importOriginal<typeof import('jspdf')>();
  class TestPdf extends original.jsPDF {
    constructor(...args: ConstructorParameters<typeof original.jsPDF>) {
      super(...args);
      this.save = save;
    }
  }
  return { ...original, jsPDF: TestPdf };
});

const seller = (overrides: Partial<SettlementSeller> = {}): SettlementSeller => ({
  sellerNumber: 7,
  firstName: 'Anna',
  lastName: 'Rad',
  street: 'Münsterplatz 1',
  zipCode: '89073',
  city: 'Ulm',
  revenue: 140,
  commission: 14,
  intakeFee: 1.5,
  payout: 124.5,
  paid: true,
  ...overrides,
});
const sale = (overrides: Partial<SettlementSale> = {}): SettlementSale => ({
  soldAt: Date.UTC(2026, 9, 17, 9),
  title: 'Trekkingrad',
  category: 'Fahrräder',
  sellerNumber: 7,
  listPrice: 150,
  totalAmount: 140,
  priceSource: 'offer',
  commission: 14,
  payout: 126,
  directSale: false,
  ...overrides,
});
const settlement = (sellers: SettlementSeller[], sales: SettlementSale[]): SettlementExport => ({
  event: { title: 'Fahrradmarkt', location: 'Ulm', startDate: 0, endDate: 0, commission: 10 },
  sellers,
  sales,
});

describe('settlement export', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('has one row per seller with address, totals and payout', () => {
    expect(sellerRows([seller()])[0]).toEqual([
      '7',
      'Anna Rad',
      'Münsterplatz 1, 89073 Ulm',
      '140,00',
      '14,00',
      '1,50',
      '124,50',
      'ja',
    ]);
    expect(sellerRows([seller({ sellerNumber: undefined, paid: false, payout: -3 })])[0]).toEqual(
      expect.arrayContaining(['–', '-3,00', 'nein'])
    );
  });

  it('has one row per sale with prices and where the price came from', () => {
    const [row] = saleRows([sale()]);
    expect(row.slice(1)).toEqual([
      '7',
      'Trekkingrad',
      'Fahrräder',
      '150,00',
      '140,00',
      'Preisvorschlag',
      '14,00',
      '126,00',
    ]);
  });

  it('names the discount instead of the list price (#489)', () => {
    const source = (overrides: Partial<SettlementSale>) => saleRows([sale(overrides)])[0][6];
    expect(source({ priceSource: 'list', discountPercent: 25 })).toBe('25 % Rabatt');
    expect(source({ priceSource: 'list', discountPercent: 25, directSale: true })).toBe(
      '25 % Rabatt, direkt bezahlt'
    );
    expect(source({ priceSource: 'list' })).toBe('Listenpreis');
    expect(source({ priceSource: 'offer' })).toBe('Preisvorschlag');
  });

  it('calls only what a seller gets the payout, and the cap column what it is (#495)', () => {
    expect(sellerHeaders(['feeCap'])).toEqual(
      expect.arrayContaining(['Vom Deckel erstattet (€)', 'Auszahlung (€)'])
    );
    expect(saleHeaders().at(-1)).toBe('Nach Provision (€)');
  });

  it.each(['de', 'en'])('breaks no word in the header of the PDF (%s)', async (language) => {
    await i18n.changeLanguage(language);
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    for (const [headers, columns] of [
      [sellerHeaders(), sellerColumns()],
      [sellerHeaders(['feeCap']), sellerColumns(1)],
      [sellerHeaders(['feeCap', 'prepaidFee', 'payoutRounding']), sellerColumns(3)],
      [saleHeaders(), SALE_COLUMNS],
    ] as const) {
      headers.forEach((header, index) => {
        const lines = doc.splitTextToSize(header, columns[index] - 2) as string[];
        expect(lines.join(' ')).toBe(header);
      });
    }
    await i18n.changeLanguage('de');
  });

  it('has the fee cap column at every event with a cap, credits or not', () => {
    const columns = (data: SettlementExport) => sellersCsv(data).split('\r\n')[0].split(';').length;
    const capped = (sellers: SettlementSeller[]) => ({
      ...settlement(sellers, []),
      event: { ...settlement([], []).event, maxFeesPerSeller: 20 },
    });
    expect(columns(settlement([seller()], []))).toBe(8);
    expect(columns(capped([seller()]))).toBe(9);
    expect(columns(capped([seller({ feeCapCredit: 3 })]))).toBe(9);
  });

  it('shows fees paid beforehand and the rounding, so the payout adds up', () => {
    const data = settlement(
      [seller({ prepaidFee: 3, payoutRounding: -0.4, paid: true, paidByTransfer: true })],
      []
    );
    const [header, row] = sellersCsv(data).split('\r\n');
    expect(header.split(';').slice(6, 8)).toEqual(['Vorab bezahlt (€)', 'Gerundet (€)']);
    expect(row.split(';').slice(6, 8)).toEqual(['3,00', '-0,40']);
    expect(row.split(';').at(-1)).toBe('überwiesen');
  });

  it('names the fee group of each seller', () => {
    const data = {
      ...settlement([seller({ feeGroup: 'Vereinsmitglieder' }), seller({ sellerNumber: 8 })], []),
      event: { ...settlement([], []).event, feeGroups: true },
    };
    const [header, first, second] = sellersCsv(data).split('\r\n');
    expect(header.split(';').at(-1)).toBe('Gebührengruppe');
    expect(first.split(';').at(-1)).toBe('Vereinsmitglieder');
    expect(second.split(';').at(-1)).toBe('');
    expect(sellerRows(data.sellers, [], 'name')[0][1]).toBe('Anna Rad (Vereinsmitglieder)');
  });

  it('writes two CSV tables that spreadsheets open', () => {
    const data = settlement([seller()], [sale({ title: 'Rad; "Cube"' })]);
    expect(sellersCsv(data).startsWith('\uFEFFNr.;Verkäufer;Anschrift;Umsatz (€)')).toBe(true);
    expect(salesCsv(data)).toContain(';"Rad; ""Cube""";');
  });

  it('builds a PDF with both tables that grows to more pages', () => {
    expect(buildSettlementPdf(settlement([seller()], [sale()])).getNumberOfPages()).toBe(1);
    const many = Array.from({ length: 80 }, (_, i) => sale({ title: `Rad ${i}` }));
    expect(buildSettlementPdf(settlement([seller()], many)).getNumberOfPages()).toBeGreaterThan(1);
  });

  it('names the least commission in the PDF (#362)', () => {
    const plain = settlement([seller()], [sale()]);
    expect(buildSettlementPdf(plain).output()).not.toContain('mindestens');
    plain.event.minCommission = 0.5;
    expect(buildSettlementPdf(plain).output()).toContain('mindestens 0,50');
  });

  it('names the files after the bazaar', async () => {
    await downloadSettlementPdf(settlement([], []));
    expect(save.mock.calls[0][0]).toBe('Abrechnung-Fahrradmarkt.pdf');

    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    vi.stubGlobal('URL', { ...URL, createObjectURL: () => 'blob:1', revokeObjectURL: vi.fn() });
    await downloadSettlementCsv(settlement([], []), 'sales');
    expect((click.mock.contexts[0] as HTMLAnchorElement).download).toBe(
      'Abrechnung-Verkaeufe-Fahrradmarkt.csv'
    );
  });
});
