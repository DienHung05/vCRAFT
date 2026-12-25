import { foldVietnamese, searchTerms } from '@vcraft/utils';

/** What a visitor's product question asks for: words to look up and, when they gave one, a price range. */
export interface CatalogQuery {
  terms: string[];
  minPrice?: number;
  maxPrice?: number;
  /** Set when they ask for the cheapest or the most expensive piece. */
  sort?: 'cheapest' | 'priciest';
}

const UNITS: Record<string, number> = {
  k: 1e3,
  nghin: 1e3,
  ngan: 1e3,
  thousand: 1e3,
  tr: 1e6,
  trieu: 1e6,
  million: 1e6,
};

const AMOUNT = String.raw`(\d[\d.,]*)\s*(k|nghin|ngan|thousand|trieu|tr|million)?(?:\s*(?:vnd|dong|d))?(?![a-z0-9])`;
const RANGE = new RegExp(
  String.raw`(?:\b(?:tu|from|between|khoang)\s+)?${AMOUNT}\s*(?:-|–|den|toi|to|and)\s*${AMOUNT}`,
);
const MAX = new RegExp(
  String.raw`\b(?:duoi|toi da|khong qua|nho hon|re hon|under|below|less than|up to|at most|cheaper than)\s+${AMOUNT}`,
);
const MIN = new RegExp(
  String.raw`\b(?:tren|it nhat|toi thieu|hon|over|above|more than|at least|from|tu)\s+${AMOUNT}`,
);

// Below this a bare number is a size, a count or a year, not a price in VND.
const MIN_PLAUSIBLE_PRICE = 10_000;

function toVnd(digits: string, unit: string | undefined): number | undefined {
  const factor = unit ? UNITS[unit] : undefined;
  // With a unit "1,5" is a decimal; without one "500.000" uses separators.
  const value = factor
    ? Number(digits.replace(',', '.').replace(/\.$/, '')) * factor
    : Number(digits.replace(/[.,]/g, ''));
  return Number.isFinite(value) && value >= MIN_PLAUSIBLE_PRICE ? Math.round(value) : undefined;
}

const CHEAPEST =
  /\b(?:(?:gia )?re nhat|gia (?:ca )?thap nhat|cheapest|least expensive|lowest[- ]priced?)\b/;
const PRICIEST =
  /\b(?:(?:gia )?(?:dat|mac) nhat|gia (?:ca )?cao nhat|most expensive|priciest|highest[- ]priced?)\b/;
// "Trong số đó món nào…": points at the earlier list and names nothing itself.
const BACK_REFERENCE =
  /\btrong (?:so|cac mon|nhung mon|may mon) (?:do|nay|tren|kia)\b|\bof (?:these|those|them)\b/;

// "Đồ gốm rẻ nhất" ranks the whole catalogue: every piece here is pottery.
const ANY_POTTERY = /\b(?:do )?gom(?: su)?\b|\b(?:pottery|ceramics?|pieces?|items?)\b/;

// Words of a question that never name a product.
const FILLER = new Set(
  (
    'co khong nao gi cho toi minh em anh chi ban voi nhe a oi muon can tim mua xem la thi va hay cai chiec mon loai mau ' +
    'san pham gia tien vnd dong khoang tam duoi tren tu den hon re nhat ' +
    'do you have any a an the i want need looking for show me find some is are there with of in to and price product products ' +
    'under below over above between from less more than up at most least cheaper which what one ones'
  ).split(' '),
);

/** `query` is the search phrase, `message` the visitor's own words (the classifier may drop the price). */
export function parseCatalogQuery(query: string, message = query): CatalogQuery {
  const words = (text: string) => foldVietnamese(text).toLowerCase();
  const read = (text: string): Pick<CatalogQuery, 'minPrice' | 'maxPrice'> => {
    const range = RANGE.exec(text);
    if (range?.[1] && range[3]) {
      // "300 - 500k": the unit belongs to both ends.
      const from = toVnd(range[1], range[2] ?? range[4]);
      const to = toVnd(range[3], range[4]);
      if (from !== undefined && to !== undefined && from <= to)
        return { minPrice: from, maxPrice: to };
    }
    const max = MAX.exec(text);
    const maxPrice = max?.[1] ? toVnd(max[1], max[2]) : undefined;
    if (maxPrice !== undefined) return { maxPrice };
    const min = MIN.exec(text);
    const minPrice = min?.[1] ? toVnd(min[1], min[2]) : undefined;
    return minPrice !== undefined ? { minPrice } : {};
  };
  const inMessage = read(words(message));
  const price = Object.keys(inMessage).length > 0 ? inMessage : read(words(query));
  const sortOf = (text: string): CatalogQuery['sort'] =>
    CHEAPEST.test(text) ? 'cheapest' : PRICIEST.test(text) ? 'priciest' : undefined;
  const sort = sortOf(words(message)) ?? sortOf(words(query));
  const withoutAmounts = words(query)
    // Taken out as phrases: on its own "dat" is also clay ("đất").
    .replace(new RegExp(CHEAPEST, 'g'), ' ')
    .replace(new RegExp(PRICIEST, 'g'), ' ')
    .replace(new RegExp(BACK_REFERENCE, 'g'), ' ')
    .replace(new RegExp(RANGE, 'g'), (match, from, unit, to, toUnit) =>
      toVnd(from, unit ?? toUnit) === undefined || toVnd(to, toUnit) === undefined ? match : ' ',
    )
    .replace(new RegExp(AMOUNT, 'g'), (match, digits, unit) =>
      toVnd(digits, unit) === undefined ? match : ' ',
    );
  const termsOf = (text: string) =>
    [...new Set(searchTerms(text))].filter((term) => !FILLER.has(term));
  // Every piece comes from the village, so its name narrows nothing ("bat" would also mean a bowl).
  const named = termsOf(withoutAmounts.replace(/\bbat trang\b/g, ' '));
  if (sort) {
    const ranked = withoutAmounts
      .replace(/\bbat trang\b/g, ' ')
      .replace(new RegExp(ANY_POTTERY, 'g'), ' ');
    return { terms: termsOf(ranked), ...price, sort };
  }
  return { terms: named.length > 0 ? named : termsOf(withoutAmounts), ...price };
}
