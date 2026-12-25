import { describe, expect, it } from 'vitest';
import { parseCatalogQuery } from './catalog-query';

describe('parseCatalogQuery', () => {
  it.each([
    ['Có bình hoa nào dưới 500k không?', { terms: ['binh', 'hoa'], maxPrice: 500_000 }],
    ['ấm chén dưới 500.000đ', { terms: ['am', 'chen'], maxPrice: 500_000 }],
    ['lọ hoa trên 1,5 triệu', { terms: ['lo', 'hoa'], minPrice: 1_500_000 }],
    ['cốc từ 100k đến 300k', { terms: ['coc'], minPrice: 100_000, maxPrice: 300_000 }],
    ['cốc 100 - 300k', { terms: ['coc'], minPrice: 100_000, maxPrice: 300_000 }],
    ['do you have a vase under 1 million', { terms: ['vase'], maxPrice: 1_000_000 }],
    ['bình Bát Tràng dưới 500k', { terms: ['binh'], maxPrice: 500_000 }],
    ['gốm Bát Tràng', { terms: ['gom'] }],
    ['món nào rẻ nhất?', { terms: [], sort: 'cheapest' }],
    ['Trong số đó cái nào rẻ nhất', { terms: [], sort: 'cheapest' }],
    ['đồ gốm Bát Tràng rẻ nhất', { terms: [], sort: 'cheapest' }],
    ['ấm chén dưới 1 triệu rẻ nhất', { terms: ['am', 'chen'], maxPrice: 1e6, sort: 'cheapest' }],
    ['bình đất nung đắt nhất', { terms: ['binh', 'dat', 'nung'], sort: 'priciest' }],
    ['which vase is the cheapest', { terms: ['vase'], sort: 'cheapest' }],
    ['bình cao nhất', { terms: ['binh', 'cao'] }],
    ['bình hút lộc men lam', { terms: ['binh', 'hut', 'loc', 'men', 'lam'] }],
  ])('%s', (message, expected) => {
    expect(parseCatalogQuery(message)).toEqual(expected);
  });

  it('takes the price from the message when the search phrase dropped it', () => {
    expect(parseCatalogQuery('bình hoa', 'Có bình hoa nào dưới 500k không?')).toEqual({
      terms: ['binh', 'hoa'],
      maxPrice: 500_000,
    });
  });

  it('takes the order from the message when the search phrase dropped it', () => {
    expect(parseCatalogQuery('bộ ấm chén', 'cái nào rẻ nhất?')).toEqual({
      terms: ['bo', 'am', 'chen'],
      sort: 'cheapest',
    });
  });

  it('does not read a size or a count as a price', () => {
    expect(parseCatalogQuery('bình cao trên 30 cm')).not.toHaveProperty('minPrice');
    expect(parseCatalogQuery('bộ 6 chén')).toEqual({ terms: ['bo', '6', 'chen'] });
  });
});
