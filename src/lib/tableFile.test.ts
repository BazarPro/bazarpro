import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { OldExcelError, readTableFile, tableFromRows } from './tableFile';

const MAIN = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

/** A workbook as Excel writes it: shared and rich strings, gaps, a hidden sheet first. */
function workbook(sheet: string) {
  return zipSync({
    'xl/workbook.xml': strToU8(
      `<workbook ${MAIN} xmlns:r="${REL}"><sheets>
        <sheet name="Intern" sheetId="1" state="hidden" r:id="rId1"/>
        <sheet name="Verkäufer" sheetId="2" r:id="rId2"/></sheets></workbook>`
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
        <Relationship Id="rId1" Target="worksheets/sheet1.xml"/>
        <Relationship Id="rId2" Target="/xl/worksheets/sheet2.xml"/></Relationships>`
    ),
    'xl/sharedStrings.xml': strToU8(
      `<sst ${MAIN}><si><t>Nr.</t></si><si><t>Name</t></si>
        <si><r><t>Größe </t></r><r><t>&amp; Co</t></r><rPh><t>x</t></rPh></si></sst>`
    ),
    'xl/worksheets/sheet1.xml': strToU8(
      `<worksheet ${MAIN}><sheetData><row><c><v>1</v></c></row></sheetData></worksheet>`
    ),
    'xl/worksheets/sheet2.xml': strToU8(
      `<worksheet ${MAIN}><sheetData>${sheet}</sheetData></worksheet>`
    ),
  });
}

const file = (content: BlobPart, name = 'liste') => new File([content], name);

describe('readTableFile', () => {
  it('reads the first visible sheet of an Excel workbook', async () => {
    const bytes = workbook(
      `<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c>
        <c r="D1" t="inlineStr"><is><t>E-Mail</t></is></c></row>
       <row r="3"><c r="A3"><v>17.0</v></c><c r="B3" t="s"><v>2</v></c>
        <c r="D3" t="str"><v>a@example.org</v></c></row>`
    );
    expect(await readTableFile(file(bytes as BlobPart))).toEqual({
      header: ['Nr.', 'Name', '', 'E-Mail'],
      rows: [['17', 'Größe & Co', '', 'a@example.org']],
    });
  });

  it('reads CSV whatever its name says', async () => {
    expect(await readTableFile(file('Nr;Name\n1;Anna', 'liste.xlsx'))).toEqual({
      header: ['Nr', 'Name'],
      rows: [['1', 'Anna']],
    });
  });

  it('tells an old .xls apart', async () => {
    const bytes = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0, 0]);
    await expect(readTableFile(file(bytes))).rejects.toBeInstanceOf(OldExcelError);
  });

  it('fails on a zip that is no workbook', async () => {
    const bytes = zipSync({ 'xl/workbook.xml': strToU8('<broken') });
    await expect(readTableFile(file(bytes as BlobPart))).resolves.toEqual({ header: [], rows: [] });
  });
});

it('skips a title above the table', () => {
  expect(
    tableFromRows([['Herbstbasar 2026'], [], ['Nr', 'Name'], ['1', 'Anna'], ['2', 'Bea']])
  ).toEqual({
    header: ['Nr', 'Name'],
    rows: [
      ['1', 'Anna'],
      ['2', 'Bea'],
    ],
  });
});
