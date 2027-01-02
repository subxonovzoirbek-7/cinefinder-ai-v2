import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { lookupMoviePoster } from '../src/services/posterService.js';

describe('Multi-source Movie Poster Resolver (zero-key live check)', () => {
  it('finds real 600px poster for Hollywood movie (Inception 2010)', async () => {
    const res = await lookupMoviePoster({ title: 'Muqaddima', originalTitle: 'Inception', year: 2010, mediaType: 'movie' });
    assert.ok(res.posterUrl, 'Expected a poster URL for Inception');
    assert.match(res.posterUrl!, /^https:\/\//);
    assert.ok(res.source !== null);
  });

  it('finds real poster for TV series (Breaking Bad 2008)', async () => {
    const res = await lookupMoviePoster({ title: 'Breaking Bad', originalTitle: 'Breaking Bad', year: 2008, mediaType: 'tv' });
    assert.ok(res.posterUrl, 'Expected a poster URL for Breaking Bad');
    assert.match(res.posterUrl!, /^https:\/\//);
  });

  it('finds real poster for Uzbek classic movie (Shum bola 1977/1978)', async () => {
    const res = await lookupMoviePoster({ title: 'Shum bola', originalTitle: 'Shum bola', year: 1977, mediaType: 'movie' });
    assert.ok(res.posterUrl, 'Expected a poster URL for Shum bola');
    assert.match(res.posterUrl!, /^https:\/\//);
  });

  it('returns null instead of a wrong poster for nonexistent gibberish title', async () => {
    const res = await lookupMoviePoster({ title: 'zxqvbnm_nonexistent_movie_999999', year: 2099, mediaType: 'movie' });
    assert.equal(res.posterUrl, null);
  });
});
