import { JOURNAL_STAGES } from '@vcraft/domain';
import { Badge, buttonVariants, Card, cn, ProductFigure, SealMark } from '@vcraft/ui';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { ViewTransition } from 'react';
import { Breadcrumbs } from '@/components/breadcrumbs';
import { DataUnavailable } from '@/components/data-unavailable';
import { ImageSlot } from '@/components/image-slot';
import { UsdRateNote, UsdReference } from '@/components/usd-reference';
import { JourneySummary } from '@/experience/journey/journey-summary';
import { Reveal } from '@/experience/motion/reveal';
import { BuyButtons } from '@/features/cart/buy-buttons';
import { fetchProduct, fetchProducts, fetchSlugRedirect } from '@/features/catalog/exhibition-api';
import { presetKindOf } from '@/features/catalog/preset-figure';
import { ProductCard, productImageTransition } from '@/features/catalog/product-card';
import { GalleryTrigger, ProductGallery } from '@/features/catalog/product-gallery';
import { ProductQr } from '@/features/catalog/product-qr';
import {
  altFor,
  type GallerySlide,
  gallerySlide,
  photoFromUrl,
  slotPhoto,
  tintOf,
  toLogEntries,
  toProductCardView,
} from '@/features/catalog/view-models';
import { FavouriteButton } from '@/features/favourites/favourite-button';
import { Link, permanentRedirect } from '@/i18n/navigation';
import { formatDeclaredDate } from '@/lib/declared-date';
import { frameRatioOf } from '@/lib/images';
import { resolveLocale } from '@/lib/locale';
import { optionalTextFor, textFor } from '@/lib/localized-text';
import { jsonLd, metaDescription, pageMetadata } from '@/lib/seo/page-metadata';
import { localizedPath } from '@/lib/seo/sitemap-entries';
import { siteOrigin, traceShortUrl } from '@/lib/site';
import { fallbackLang, vietnameseOnlyLang } from '@/lib/vietnamese-text';

// Dữ liệu lấy từ API lúc có yêu cầu (không dựng tĩnh lúc build, khi API có thể chưa chạy).
export const dynamic = 'force-dynamic';

export async function generateMetadata({
  params,
}: PageProps<'/[locale]/san-pham/[slug]'>): Promise<Metadata> {
  const locale = await resolveLocale(params);
  const { slug } = await params;
  const result = await fetchProduct(slug);
  if (result.status !== 'ok') return { robots: { index: false } };
  const { product } = result.data;
  return pageMetadata({
    locale,
    href: { pathname: '/san-pham/[slug]', params: { slug: product.slug } },
    title: textFor(locale, product.name, product.nameEn),
    description: metaDescription(
      textFor(locale, product.description, product.descriptionEn) ||
        textFor(locale, product.name, product.nameEn),
    ),
  });
}

/** Chi tiết sản phẩm (FR-PRD, BRAND §9): ảnh 4:5 sticky bên trái, thông tin bên phải, nhật ký rút gọn. */
export default async function ProductPage({ params }: PageProps<'/[locale]/san-pham/[slug]'>) {
  const locale = await resolveLocale(params);
  const { slug } = await params;
  const result = await fetchProduct(slug);
  if (result.status === 'not-found') {
    // A product renamed since the link was shared: send the visitor to its current URL (PLAN E5).
    const moved = await fetchSlugRedirect('products', slug);
    if (moved.status === 'ok') {
      permanentRedirect({
        href: { pathname: '/san-pham/[slug]', params: { slug: moved.data.slug } },
        locale,
      });
    }
    notFound();
  }
  if (result.status === 'unavailable') {
    const errors = await getTranslations('errors.generic');
    return <DataUnavailable heading={errors('title')} />;
  }
  const { product, household, journal } = result.data;
  const [t, common, stages, categories, preset, format, siblings, trace, cart] = await Promise.all([
    getTranslations('product'),
    getTranslations('common'),
    getTranslations('stages'),
    getTranslations('catalog.categories'),
    getTranslations('presetFigure'),
    getFormatter(),
    fetchProducts({ household: household.slug, limit: 5 }),
    getTranslations('trace'),
    getTranslations('cart'),
  ]);
  const log = toLogEntries(journal);
  const first = log[0];
  const last = log.at(-1);
  const name = textFor(locale, product.name, product.nameEn);
  const description = textFor(locale, product.description, product.descriptionEn);
  const material = optionalTextFor(locale, product.material, product.materialEn);
  const dimensions = optionalTextFor(locale, product.dimensions, product.dimensionsEn);
  const sold = product.status === 'SOLD';
  const tint = tintOf(product.traceCode);
  const image = photoFromUrl(
    product.coverUrl,
    altFor(locale, product.coverAlt ?? name, product.coverAltEn),
    product.coverVariants,
  );
  const presetKind = presetKindOf(product.category, product.name);
  // Thumbnails under the cover: the photos the household added to the product (other than the cover itself, and only
  // once processed), then those it attached to a journal entry. There is no stand-in picture.
  const extraPhotos = [
    ...product.images
      .filter((own) => own.url && own.url !== product.coverUrl)
      .slice(0, 4)
      .map((own) => ({
        key: own.mediaId,
        alt: own.alt,
        tint,
        view: photoFromUrl(own.url, own.alt, own.variants),
      })),
    ...log.slice(1, 5).flatMap((e) =>
      e.images.slice(0, 1).map((own) => {
        const alt = stages(`${e.stage}.name`);
        return { key: e.hash, alt, tint: e.tint, view: photoFromUrl(own.url, alt, own.variants) };
      }),
    ),
  ];
  // Slides of the lightbox: the cover when it is a real photo, then the extra photos, in page order.
  const coverSlide = gallerySlide(image);
  const extraSlides = extraPhotos.map((photo) => gallerySlide(photo.view));
  const slides: GallerySlide[] = [coverSlide, ...extraSlides].filter(
    (slide): slide is GallerySlide => slide !== undefined,
  );
  const thumbOffset = coverSlide ? 1 : 0;
  const more =
    siblings.status === 'ok'
      ? siblings.data.data.filter((p) => p.slug !== product.slug).slice(0, 4)
      : [];

  const cover = (
    <ImageSlot
      alt={image?.alt ?? preset(presetKind)}
      tint={tint}
      ratio={image?.variants ? frameRatioOf(image.variants) : '4/5'}
      fit="contain"
      {...slotPhoto(image)}
      priority
      sizes="(min-width: 768px) 58vw, 100vw"
      className="grid place-items-center"
    >
      {image ? null : (
        <ProductFigure kind={presetKind} className="h-3/5" body="var(--color-paper)" band={tint} />
      )}
    </ImageSlot>
  );

  // schema.org Product for search results (GH#256); the price only when the household set one.
  const productLd = jsonLd({
    '@type': 'Product',
    name,
    description: description || undefined,
    sku: product.traceCode,
    category: categories(product.category),
    brand: { '@type': 'Brand', name: household.name },
    url: `${siteOrigin()}${localizedPath({ pathname: '/san-pham/[slug]', params: { slug: product.slug } }, locale)}`,
    ...(product.priceVnd > 0 && {
      offers: {
        '@type': 'Offer',
        price: product.priceVnd,
        priceCurrency: 'VND',
        availability:
          product.stock > 0 && !sold
            ? 'https://schema.org/InStock'
            : 'https://schema.org/OutOfStock',
      },
    }),
  });

  return (
    <article className="mx-auto max-w-editorial px-gutter pt-8">
      {/* biome-ignore lint/security/noDangerouslySetInnerHtml: JSON-LD from our own data, `<` escaped. */}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: productLd }} />
      <Breadcrumbs
        className="mb-8"
        items={[
          { label: common('home'), href: '/' },
          { label: t('allProducts'), href: '/san-pham' },
          { label: name },
        ]}
      />

      <div className="grid gap-10 md:grid-cols-12 md:gap-14">
        <div className="md:col-span-7">
          <ProductGallery slides={slides}>
            <div className="md:sticky md:top-24">
              <ViewTransition
                name={productImageTransition(product.slug)}
                share="product-morph"
                default="none"
              >
                {coverSlide ? (
                  <GalleryTrigger index={0} alt={coverSlide.alt}>
                    {cover}
                  </GalleryTrigger>
                ) : (
                  cover
                )}
              </ViewTransition>
              {extraPhotos.length > 0 ? (
                <ul className="mt-4 grid grid-cols-4 gap-3" aria-label={t('gallery')}>
                  {extraPhotos.map((photo, i) => {
                    const thumb = (
                      <ImageSlot
                        alt={photo.alt}
                        tint={photo.tint}
                        ratio="1/1"
                        {...slotPhoto(photo.view)}
                        sizes="(min-width: 768px) 14vw, 22vw"
                      />
                    );
                    return (
                      <li key={photo.key}>
                        {extraSlides[i] ? (
                          <GalleryTrigger index={thumbOffset + i} alt={photo.alt}>
                            {thumb}
                          </GalleryTrigger>
                        ) : (
                          thumb
                        )}
                      </li>
                    );
                  })}
                </ul>
              ) : null}
            </div>
          </ProductGallery>
        </div>

        <div className="flex flex-col gap-8 md:col-span-5">
          <header className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="outline">{categories(product.category)}</Badge>
              {product.kind === 'OBJECT' ? (
                <Badge tone="seal">
                  <SealMark size={16} bleed={false} />
                  {common('oneOfAKind')}
                </Badge>
              ) : null}
              {sold ? <Badge tone="outline">{common('sold')}</Badge> : null}
            </div>
            <h1 className="text-h1" lang={fallbackLang(locale, product.nameEn)}>
              {name}
            </h1>
            <p className="text-ash">
              {t.rich('by', {
                household: household.name,
                link: (chunks) => (
                  <Link
                    href={{ pathname: '/nghe-nhan/[slug]', params: { slug: household.slug } }}
                    className="text-clay underline decoration-clay/40 underline-offset-4 hover:decoration-clay"
                  >
                    {chunks}
                  </Link>
                ),
              })}
            </p>
            <p className="font-display text-h2 text-ink type-soft">
              {product.priceVnd > 0
                ? format.number(product.priceVnd, 'vnd')
                : common('priceOnRequest')}
              <UsdReference vnd={product.priceVnd} className="ml-3 font-sans text-body text-ash" />
            </p>
            <UsdRateNote />
            <p className="text-small text-ash">
              {sold
                ? t('soldNote')
                : product.stock > 0
                  ? t('stock', { count: product.stock })
                  : t('soldOut')}
            </p>
          </header>

          <p className="max-w-prose-vn" lang={fallbackLang(locale, product.descriptionEn)}>
            {description}
          </p>

          {product.tags.length > 0 ? (
            <ul className="flex flex-wrap gap-2" aria-label={t('tags')}>
              {product.tags.map((tag) => (
                <li key={tag}>
                  <Badge tone="outline" className="normal-case">
                    {tag}
                  </Badge>
                </li>
              ))}
            </ul>
          ) : null}

          <div className="flex flex-col gap-3">
            {/* A sold piece can neither be bought nor start a quotation request. */}
            {sold ? null : product.priceVnd > 0 && product.stock > 0 ? (
              <BuyButtons productId={product.id} name={name} stock={product.stock} />
            ) : (
              <Link
                href={{
                  pathname: '/yeu-cau-bao-gia/moi',
                  query: { product: product.traceCode },
                }}
                className={buttonVariants({ size: 'lg' })}
              >
                {cart('askQuote')}
              </Link>
            )}
            <div className="flex flex-wrap gap-3">
              <Link
                href={{ pathname: '/nghe-nhan/[slug]', params: { slug: household.slug } }}
                className={cn(buttonVariants({ variant: 'ghost' }), 'flex-1 ring-1 ring-ink/15')}
              >
                {t('ctaWorkshop')}
              </Link>
              <FavouriteButton
                productId={product.id}
                name={name}
                variant="labelled"
                className="h-11"
              />
            </div>
          </div>

          {/* Nhật ký rút gọn 1 dòng ⇒ landing truy xuất (BRAND §9). */}
          {first && last ? (
            <Reveal>
              <Card className="flex flex-col gap-4 p-6">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="font-sans text-body font-semibold text-ink">{t('journey')}</h2>
                  <span className="font-mono text-small text-ash">{product.traceCode}</span>
                </div>
                <JourneySummary
                  label={t('journey')}
                  steps={JOURNAL_STAGES.map((stage) => {
                    const entry = log.findLast((item) => item.stage === stage);
                    const name = stages(`${stage}.name`);
                    const href = localizedPath(
                      { pathname: '/truy-xuat/[code]', params: { code: product.traceCode } },
                      locale,
                    );
                    return {
                      stage,
                      name: entry ? name : trace('stageNotRecorded', { stage: name }),
                      href: `${href}#${entry ? `log-${entry.seq + 1}` : 'journey-title'}`,
                      recorded: !!entry,
                    };
                  })}
                />
                <p className="text-small text-ash">
                  {t('journeySummary', {
                    count: log.length,
                    from: formatDeclaredDate(format, first.at, 'short'),
                    to: formatDeclaredDate(format, last.at, 'short'),
                  })}
                </p>
                <Link
                  href={{ pathname: '/truy-xuat/[code]', params: { code: product.traceCode } }}
                  className={cn(
                    buttonVariants({ variant: 'ghost', size: 'sm' }),
                    'self-start px-0 text-clay hover:bg-transparent hover:underline',
                  )}
                >
                  {t('journeyCta')} →
                </Link>
              </Card>
            </Reveal>
          ) : null}
          <ProductQr code={product.traceCode} url={traceShortUrl(product.traceCode)} />

          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-3 border-ink/10 border-t pt-6 text-small">
            {material ? (
              <>
                <dt className="text-ash">{t('material')}</dt>
                <dd lang={fallbackLang(locale, product.materialEn)}>{material}</dd>
              </>
            ) : null}
            {dimensions ? (
              <>
                <dt className="text-ash">{t('dimensions')}</dt>
                <dd lang={fallbackLang(locale, product.dimensionsEn)}>{dimensions}</dd>
              </>
            ) : null}
            {product.weightGrams ? (
              <>
                <dt className="text-ash">{t('weight')}</dt>
                <dd>
                  {format.number(product.weightGrams / 1000, { maximumFractionDigits: 1 })} kg
                </dd>
              </>
            ) : null}
            <dt className="text-ash">{t('code')}</dt>
            <dd className="font-mono tracking-widest">{product.traceCode}</dd>
          </dl>

          {product.artisanNote ? (
            <figure className="rounded-card bg-clay/8 p-6">
              <blockquote
                lang={vietnameseOnlyLang(locale)}
                className="font-display text-h3 text-ink/90 italic"
              >
                “{product.artisanNote}”
              </blockquote>
            </figure>
          ) : null}
        </div>
      </div>

      {more.length > 0 ? (
        <section className="pt-section" aria-labelledby="more-title">
          <Reveal>
            <h2 id="more-title">{t('more')}</h2>
            <ul className="mt-8 grid grid-cols-2 gap-6 md:grid-cols-4">
              {more.map((p) => (
                <li key={p.slug}>
                  <ProductCard product={toProductCardView(p, locale)} />
                </li>
              ))}
            </ul>
          </Reveal>
        </section>
      ) : null}
    </article>
  );
}
