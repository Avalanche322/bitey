/** @jest-environment node */
import {
  countryRank,
  latinVariants,
  offProduct,
  offSearch,
  OffUnavailable,
  TokenBucket,
  toCatalogProduct,
  toLatin,
  toSearchWords,
} from './off';

const raw = {
  code: '5900820000134',
  product_name: 'Mleko 2%',
  product_name_uk: 'Молоко 2%',
  brands: ['xx:Łaciate'],
  countries: ['en:poland', 'en:germany'],
  nutriments: { 'energy-kj_100g': 209.2, proteins_100g: '3.2', fat_100g: 2, carbohydrates_100g: 4.7 },
  nutrition_data_per: '100ml',
};

/** A fetch that answers each URL with the next JSON body (or a status) and records the URLs. */
function fakeFetch(answers: (object | number | Error)[]) {
  const urls: string[] = [];
  const impl = (async (url: string) => {
    urls.push(url);
    const a = answers.shift();
    if (a instanceof Error) throw a;
    if (typeof a === 'number') return { ok: a < 400, status: a, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => a };
  }) as unknown as typeof fetch;
  return { impl, urls };
}

describe('mapping an OFF product', () => {
  it('takes the same fields as the server, kcal from kJ when missing', () => {
    expect(toCatalogProduct(raw)).toMatchObject({
      code: '5900820000134',
      name: 'Mleko 2%',
      name_uk: 'Молоко 2%',
      brand: 'Łaciate',
      country_rank: 0,
      kcal_100g: 50,
      protein_100g: 3.2,
      fat_100g: 2,
      carbs_100g: 4.7,
      fiber_100g: null,
      nutrition_per: '100ml',
      adopted_product_id: null,
    });
  });

  it('skips products without a code, a name or energy', () => {
    expect(toCatalogProduct({ ...raw, code: '' })).toBeNull();
    expect(toCatalogProduct({ ...raw, product_name: null, product_name_uk: null })).toBeNull();
    expect(toCatalogProduct({ ...raw, nutriments: { proteins_100g: 3 } })).toBeNull();
  });

  it('ranks Poland, Ukraine, the EU, the rest', () => {
    expect(countryRank(['en:ukraine'])).toBe(1);
    expect(countryRank(['en:france'])).toBe(2);
    expect(countryRank([])).toBe(3);
  });
});

describe('search words', () => {
  it('drops Lucene operators and spells Cyrillic in Latin letters', () => {
    expect(toSearchWords('сир* (твердий) + "гауда"')).toBe('сир твердий гауда');
    expect(toLatin('бульдак')).toBe('buldak');
    expect(toLatin('йогурт')).toBe('yohurt');
    expect(latinVariants('гауда')).toEqual(['hauda', 'gauda']);
    expect(latinVariants('gouda')).toEqual([]);
  });
});

describe('offSearch', () => {
  it('also searches in Latin letters when the Cyrillic query finds little', async () => {
    const { impl, urls } = fakeFetch([{ hits: [] }, { hits: [raw] }]);
    const found = await offSearch('бульдак', 20, { fetchImpl: impl });
    expect(found.map((p) => p.code)).toEqual(['5900820000134']);
    expect(urls[0]).toContain('q=%D0%B1');
    expect(urls[1]).toContain('q=buldak');
  });

  it('a failed request is OffUnavailable', async () => {
    const { impl } = fakeFetch([new Error('offline')]);
    await expect(offSearch('молоко', 20, { fetchImpl: impl })).rejects.toBeInstanceOf(OffUnavailable);
  });
});

describe('offProduct', () => {
  it('finds a barcode, or null when OFF does not know it', async () => {
    const { impl } = fakeFetch([{ status: 1, product: raw }, 404]);
    expect((await offProduct('5900820000134', { fetchImpl: impl }))?.name).toBe('Mleko 2%');
    expect(await offProduct('4820000000000', { fetchImpl: impl })).toBeNull();
    expect(await offProduct('not-a-code', { fetchImpl: impl })).toBeNull();
  });
});

describe('rate limit', () => {
  it('lets the minute\'s requests through and refills evenly', () => {
    let now = 0;
    const bucket = new TokenBucket(2, () => now);
    expect([bucket.tryAcquire(), bucket.tryAcquire(), bucket.tryAcquire()]).toEqual([true, true, false]);
    now += 30_000; // half a minute: one request back
    expect([bucket.tryAcquire(), bucket.tryAcquire()]).toEqual([true, false]);
  });
});
