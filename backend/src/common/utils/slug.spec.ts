import { describe, expect, it } from 'vitest';
import { slugify } from './slug.js';

describe('slugify', () => {
  it('creates url-safe slug', () => {
    expect(slugify('Hello World!')).toBe('hello-world');
  });
});
