import { describe, expect, it } from 'vitest';
import type { Id } from '@app/lib/api/types';
import { coverUrls } from './coverUrls';

const ids = ['fA', 'fB', 'fC'] as Id<'_storage'>[];
const url = (id: string) => `https://app.test/api/files/${id}`;

describe('coverUrls', () => {
  it('keeps each picture with its bazaar when a file is gone', () => {
    // fB was deleted: the backend answers with two URLs only
    expect(coverUrls(ids, [url('fA'), url('fC')])).toEqual({
      fA: url('fA'),
      fB: '',
      fC: url('fC'),
    });
  });

  it('gives empty frames while the pictures load', () => {
    expect(coverUrls(ids, undefined)).toEqual({ fA: '', fB: '', fC: '' });
  });
});
