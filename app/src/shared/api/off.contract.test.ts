/**
 * The shared Open Food Facts contract (contracts/off/, docs/adr/0012): the server runs the same
 * examples in server/tests/catalog/test_off_contract.py, so both sides behave alike.
 * @jest-environment node
 */
import latin from '../../../../contracts/off/latin.json';
import products from '../../../../contracts/off/products.json';
import searchWords from '../../../../contracts/off/search-words.json';
import { latinVariants, toCatalogProduct, toLatin, toSearchWords } from './off';

describe('products', () => {
  it.each(products.map((e) => [e.case, e] as const))('%s', (_, e) => {
    const got = toCatalogProduct(e.raw as Record<string, unknown>);
    // The server's row has no adopted_product_id: that is added per user, not mapped.
    if (got) {
      const { adopted_product_id, ...row } = got;
      expect(adopted_product_id).toBeNull();
      expect(row).toEqual(e.expected);
    } else expect(e.expected).toBeNull();
  });
});

describe('Latin spellings', () => {
  it.each(latin.map((e) => [e.text, e] as const))('%s', (_, e) => {
    expect(toLatin(e.text)).toBe(e.latin);
    expect(latinVariants(e.text)).toEqual(e.variants);
  });
});

describe('search words', () => {
  it.each(searchWords.map((e) => [e.text, e] as const))('%s', (_, e) => {
    expect(toSearchWords(e.text)).toBe(e.words);
  });
});
