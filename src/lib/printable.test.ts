import { describe, expect, it } from 'vitest';
import { previewPage } from './pdfPreview';
import { printable } from './printable';
import { printablePdf } from './printablePdf';

describe('printable', () => {
  it('writes letters the font does not know in their plain form', () => {
    expect(printable('Ismail Yılmaz, Łukasz Đorđić, Ağaoğlu')).toBe(
      'Ismail Yilmaz, Lukasz Dordic, Agaoglu'
    );
  });

  it('keeps what the font has and leaves pictures out', () => {
    expect(printable('Größe 38 · 5 € – „Š“ © 🚲 Rad')).toBe('Größe 38 · 5 € – „Š“ ©  Rad');
  });

  it('is used for every text of a PDF, also in several lines', () => {
    const doc = printablePdf({ unit: 'mm', format: 'a4' });
    doc.text('Yılmaz', 10, 10);
    doc.text(['Łukasz', 'Jörg'], 10, 20);
    const printed = JSON.stringify(previewPage(doc, 1));
    for (const name of ['Yilmaz', 'Lukasz', 'Jörg']) expect(printed).toContain(name);
  });
});
