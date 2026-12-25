import { describe, expect, it } from 'vitest';
import type { DocumentView, Id } from './api/types';
import {
  documentArgs,
  documentsChanged,
  documentsReady,
  draftsOf,
  formatFileSize,
  titleFromFileName,
} from './documents';

const SAVED: DocumentView[] = [
  { _id: 'd1' as Id<'documents'>, title: 'Flyer', contentType: 'application/pdf', size: 2048 },
  { _id: 'd2' as Id<'documents'>, title: 'Lageplan', contentType: 'image/webp', size: 4096 },
];

describe('documents of a form', () => {
  it('writes sizes for people', () => {
    expect(formatFileSize(300)).toBe('1 kB');
    expect(formatFileSize(340 * 1024)).toBe('340 kB');
    expect(formatFileSize(1.25 * 1024 * 1024)).toMatch(/^1,3 MB$/);
  });

  it('makes a title from the name of the file', () => {
    expect(titleFromFileName('flyer_herbst  2027.pdf', 80)).toBe('flyer herbst 2027');
    expect(titleFromFileName('Regeln.v2.pdf', 80)).toBe('Regeln.v2');
    expect(titleFromFileName(`${'a'.repeat(100)}.pdf`, 80)).toHaveLength(80);
    expect(titleFromFileName('.pdf', 80)).toBe('');
  });

  it('knows when something changed', () => {
    const drafts = draftsOf(SAVED);
    expect(documentsChanged(drafts, draftsOf(SAVED))).toBe(false);
    expect(documentsChanged([], draftsOf(undefined))).toBe(false);
    expect(documentsChanged([drafts[1], drafts[0]], drafts)).toBe(true);
    expect(documentsChanged([drafts[0]], drafts)).toBe(true);
    expect(documentsChanged([{ ...drafts[0], title: 'Plakat' }, drafts[1]], drafts)).toBe(true);
    expect(documentsChanged([{ ...drafts[0], fileId: 'f1' }, drafts[1]], drafts)).toBe(true);
  });

  it('sends a saved document by its id and a new or replaced one by its upload', () => {
    const [flyer, map] = draftsOf(SAVED);
    expect(
      documentArgs([
        { ...flyer, title: ' Plakat ' },
        { ...map, fileId: 'f1' },
      ])
    ).toEqual([
      { documentId: 'd1', title: 'Plakat' },
      { fileId: 'f1', title: 'Lageplan' },
    ]);
  });

  it('waits for uploads and titles', () => {
    const [flyer] = draftsOf(SAVED);
    expect(documentsReady([flyer])).toBe(true);
    expect(documentsReady([{ ...flyer, uploading: true }])).toBe(false);
    expect(documentsReady([{ ...flyer, title: ' ' }])).toBe(false);
  });
});
