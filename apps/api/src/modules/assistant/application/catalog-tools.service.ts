import { type FilterQuery, MikroORM, type QueryOrderMap } from '@mikro-orm/core';
import { Injectable } from '@nestjs/common';
import type { CitationDto } from '@vcraft/contracts';
import { Household, Product, Workshop } from '@vcraft/database';
import { isVisitable, openState, workshopOpenState } from '@vcraft/domain';
import { parseCatalogQuery } from './catalog-query';
import { withTimeout } from './tools';

export interface ToolResult {
  name: string;
  /** What the model reads, wrapped as untrusted data. */
  result: string;
  citations: CitationDto[];
}

const LIMIT = 5;
// Rows ranked by matching words when no product has them all.
const WIDE_LIMIT = 200;

// Public paths are localized (`@vcraft/i18n` pathnames): /vi/san-pham/x is /en/products/x.
const PATHS = {
  vi: {
    product: '/vi/san-pham',
    household: '/vi/nghe-nhan',
    catalog: '/vi/san-pham',
    map: '/vi/ban-do',
  },
  en: {
    product: '/en/products',
    household: '/en/artisans',
    catalog: '/en/products',
    map: '/en/map',
  },
} as const;

// A price of 0 means the household quotes on request.
const price = (vnd: number, locale: 'vi' | 'en') =>
  vnd > 0
    ? `${new Intl.NumberFormat('vi-VN').format(vnd)} ₫`
    : locale === 'vi'
      ? 'giá liên hệ'
      : 'price on request';

// Public page paths that name one record: product slug, household slug or trace code (see `@vcraft/i18n`).
const RECORD_PAGE =
  /^\/(?:vi|en)\/(san-pham|products|nghe-nhan|artisans|truy-xuat|trace)\/([^/?#\s]+)\/?(?:[?#].*)?$/;

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim().slice(0, 160);

/**
 * The assistant's database tools, with Guest permissions only (PLAN E15): published products of approved
 * households, and showrooms that take visitors. Nothing here writes, and every call has the 3 s timeout.
 */
@Injectable()
export class CatalogToolsService {
  constructor(private readonly orm: MikroORM) {}

  /**
   * `search_catalog`: up to five published products for `query`, inside the price range named in `message`,
   * by price when the visitor asks for the cheapest or most expensive, otherwise newest first. The result says
   * how many match in all, so the model never presents these five as the whole catalogue.
   * With no exact match it widens in steps (closest words, then any price) and says so in the result, so the
   * model never reports "nothing" when something close exists.
   */
  async searchCatalog(
    query: string,
    locale: 'vi' | 'en',
    message = query,
  ): Promise<ToolResult | null> {
    const { terms, minPrice, maxPrice, sort } = parseCatalogQuery(query, message);
    const priced = minPrice !== undefined || maxPrice !== undefined;
    if (terms.length === 0 && !priced && !sort) return null;
    return withTimeout(async () => {
      const em = this.orm.em.fork();
      const orderBy: QueryOrderMap<Product>[] = [
        ...(sort ? [{ priceVnd: sort === 'cheapest' ? ('asc' as const) : ('desc' as const) }] : []),
        { publishedAt: 'desc' },
      ];
      const filterOf = (
        matching: FilterQuery<Product>[],
        inRange = priced,
      ): FilterQuery<Product> => ({
        $and: [
          { status: 'PUBLISHED', household: { status: 'APPROVED' } },
          // A price of 0 means "on request", so it is never inside a range nor the cheapest.
          ...(inRange
            ? [{ priceVnd: { $gte: minPrice ?? 1, ...(maxPrice && { $lte: maxPrice }) } }]
            : sort
              ? [{ priceVnd: { $gte: 1 } }]
              : []),
          ...matching,
        ],
      });
      const find = (matching: FilterQuery<Product>[], limit: number, inRange = priced) =>
        em.find(Product, filterOf(matching, inRange), { populate: ['household'], orderBy, limit });
      const like = terms.map((term) => ({ searchText: { $like: `%${term}%` } }));

      let note = '';
      let products = await find(like, LIMIT);
      const total =
        products.length < LIMIT ? products.length : await em.count(Product, filterOf(like));
      if (products.length === 0 && terms.length > 1) {
        const partial = await find([{ $or: like }], WIDE_LIMIT);
        const score = (p: Product) => terms.filter((t) => p.searchText?.includes(t)).length;
        const best = Math.max(0, ...partial.map(score));
        products = partial.filter((p) => score(p) === best).slice(0, LIMIT);
        note = `No product matches every word of "${query}". Closest matches:\n`;
      }
      if (products.length === 0 && priced && terms.length > 0) {
        products = await find(like, LIMIT, false);
        note =
          'No matching product in the requested price range. The same products at other prices:\n';
      }
      const order =
        sort === 'cheapest'
          ? 'cheapest first'
          : sort === 'priciest'
            ? 'most expensive first'
            : 'newest first, not sorted by price';
      if (!note && products.length > 0)
        note = `${total} published product(s) match, ${products.length} shown, ${order}. Do not present a partial list as complete:\n`;
      const citations = products.map((p) => ({
        title: p.name,
        url: `${PATHS[locale].product}/${p.slug}`,
        type: 'PRODUCT' as const,
      }));
      const lines = products.map(
        (p, i) =>
          `- ${p.name} (${p.household.name}), ${price(p.priceVnd, locale)}: ${citations[i]?.url}`,
      );
      return {
        name: 'search_catalog',
        result: lines.length
          ? note + lines.join('\n')
          : `No published product matches "${query}". Suggest ${PATHS[locale].catalog} or a quote request.`,
        citations,
      };
    });
  }

  /**
   * Resolves a product, household or trace page path into one factual line for the model (FR-AST-05):
   * the product's name, category and household, or the household's name and village. Only published
   * products of approved households are named, as on the public pages. Any other path gives null.
   */
  async pageContext(pagePath: string, locale: 'vi' | 'en'): Promise<string | null> {
    const record = await this.recordAt(pagePath, locale);
    return record && `This page is ${record.line}`;
  }

  /** The product or household an earlier answer linked to, looked up again by its link, not by its name. */
  async referencedItem(path: string, locale: 'vi' | 'en'): Promise<ToolResult | null> {
    const record = await this.recordAt(path, locale);
    return (
      record && {
        name: 'referenced_item',
        result: `The question is about ${record.line}${record.price ? ` Price: ${record.price}.` : ''}`,
        citations: [record.citation],
      }
    );
  }

  private async recordAt(
    pagePath: string,
    locale: 'vi' | 'en',
  ): Promise<{ line: string; price?: string; citation: CitationDto } | null> {
    const match = RECORD_PAGE.exec(pagePath);
    const kind = match?.[1];
    const key = match?.[2];
    if (!kind || !key) return null;
    return withTimeout(async () => {
      const em = this.orm.em.fork();
      if (kind === 'nghe-nhan' || kind === 'artisans') {
        const household = await em.findOne(Household, { slug: key, status: 'APPROVED' });
        if (!household) return null;
        const village = household.village ? ` in the village ${oneLine(household.village)}` : '';
        return {
          line: `the household "${oneLine(household.name)}"${village}.`,
          citation: {
            title: household.name.slice(0, 200),
            url: `${PATHS[locale].household}/${household.slug}`,
            type: 'HOUSEHOLD' as const,
          },
        };
      }
      const where =
        kind === 'truy-xuat' || kind === 'trace' ? { traceCode: key.toUpperCase() } : { slug: key };
      const product = await em.findOne(
        Product,
        { ...where, status: 'PUBLISHED', household: { status: 'APPROVED' } },
        { populate: ['household'] },
      );
      if (!product) return null;
      const { household } = product;
      const village = household.village ? `, village ${oneLine(household.village)}` : '';
      return {
        line: `the product "${oneLine(product.name)}" (category ${product.category}), made by the household "${oneLine(household.name)}"${village}: ${PATHS[locale].household}/${household.slug}.`,
        price: price(product.priceVnd, locale),
        citation: {
          title: product.name.slice(0, 200),
          url: `${PATHS[locale].product}/${product.slug}`,
          type: 'PRODUCT' as const,
        },
      };
    });
  }

  /** `get_open_workshops`: showrooms of approved households that are open at `now` (Vietnam time). */
  async openWorkshops(now: Date, locale: 'vi' | 'en'): Promise<ToolResult | null> {
    return withTimeout(async () => {
      const workshops = await this.orm.em
        .fork()
        .find(
          Workshop,
          { acceptsVisitors: true, household: { status: 'APPROVED' } },
          { populate: ['household'], orderBy: { name: 'asc' } },
        );
      const open = workshops.filter(
        (w) => isVisitable(w) && w.openingHours && workshopOpenState(w, now).open,
      );
      const shown = open.slice(0, LIMIT);
      const citations = shown.map((w) => ({
        title: w.household.name,
        url: `${PATHS[locale].household}/${w.household.slug}`,
        type: 'HOUSEHOLD' as const,
      }));
      const lines = shown.map((w, i) => {
        const state = openState(w.openingHours ?? [], now);
        const until = state.open ? ` until ${state.closesAt}` : '';
        return `- ${w.name}, ${w.address} (${w.household.name}), open${until}: ${citations[i]?.url}`;
      });
      return {
        name: 'get_open_workshops',
        result: lines.length
          ? `${open.length} showroom(s) open now:\n${lines.join('\n')}`
          : `No showroom with published opening hours is open right now. Suggest ${PATHS[locale].map} to see visiting hours.`,
        citations,
      };
    });
  }
}
