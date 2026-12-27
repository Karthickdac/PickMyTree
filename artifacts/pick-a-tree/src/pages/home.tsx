import { Link } from 'wouter';
import { MotionConfig, motion, useReducedMotion } from 'framer-motion';
import { ArrowRight, ArrowUpRight, BadgeCheck, Building2, ChevronDown, Coins, Gift, HeartHandshake, MapPin, Package, QrCode, Route, Scale, ShieldCheck, Tractor, TreeDeciduous, Truck, Sparkles } from 'lucide-react';
import { useGetPublicHomeBanner, useListPublicFarms, useListPublicTrees } from '@workspace/api-client-react';
import { errorMessage, IMAGES, SPECIES, useSeo } from '@/lib/brand';
import { ErrorState, Eyebrow, IllustrativeImage, Reveal, Section } from '@/components/site/bits';
import { translatePublicCopy, useSiteLanguage } from '@/components/site/language';
import { Skeleton } from '@/components/ui/skeleton';
import { BASELINE_HOME_BANNER } from '@/lib/public-content';
import campaignPhoto from '@assets/WhatsApp_Image_2026-12-10_at_7.06.32_PM_1797058901375.jpeg';

const ease = [0.2, 0.7, 0.2, 1] as const;

function Hero() {
  const { locale } = useSiteLanguage();
  const reducedMotion = useReducedMotion();
  const bannerQuery = useGetPublicHomeBanner();
  const trees = useListPublicTrees({});
  const farms = useListPublicFarms();
  const treeCount = trees.data?.length ?? 0;
  const farmCount = farms.data?.length ?? 0;
  const banner = bannerQuery.data;
  const content = banner ?? BASELINE_HOME_BANNER.data;
  const words = locale === 'ta'
    ? [content.line1Ta, content.line2Ta, content.line3Ta]
    : [content.line1En, content.line2En, content.line3En];
  const eyebrow = locale === 'ta' ? content.eyebrowTa : content.eyebrowEn;
  const description = locale === 'ta' ? content.descriptionTa : content.descriptionEn;
  const heroColumns = locale === 'ta' ? 'xl:grid-cols-[1fr_1.05fr]' : 'xl:grid-cols-[0.92fr_1.08fr]';

  return (
    <section className="home-hero relative overflow-hidden bg-background">
      <div className="absolute inset-0 hero-paper" aria-hidden="true" />
      <div className={`relative mx-auto grid min-h-0 max-w-[1440px] items-center gap-7 px-5 pb-14 pt-10 md:px-10 md:pb-16 md:pt-12 xl:min-h-[590px] ${heroColumns} xl:gap-10 xl:px-16`}>
        <div className="relative z-10 max-w-2xl">
          <motion.p initial={reducedMotion ? false : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.65, ease }} className="eyebrow mb-6 flex items-center gap-2 text-leaf">
            <MapPin className="h-3.5 w-3.5 text-harvest" /> {eyebrow}
          </motion.p>
          <h1 className="font-display text-[2.5rem] font-light leading-[1.08] tracking-[-0.04em] text-emerald sm:text-5xl md:text-6xl xl:text-[4.5rem]" data-testid="text-home-hero-title">
            {words.map((w, i) => (
              <motion.span key={`${w}-${i}`} className="block" initial={reducedMotion ? false : { opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.75, delay: reducedMotion ? 0 : 0.08 + i * 0.12, ease }}>
                {i === 1 ? <em className="font-light text-harvest">{w}</em> : w}
              </motion.span>
            ))}
          </h1>
          <motion.div initial={reducedMotion ? false : { opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, delay: 0.28, ease }}>
            <p className="mt-7 max-w-xl text-base leading-8 text-foreground/75 md:text-lg">{description}</p>
            <p className="mt-4 font-display text-xl text-emerald md:text-2xl">உங்கள் பெயரில் ஒரு மரம் <span className="text-harvest">·</span> <span className="text-base text-foreground/70 md:text-lg">a tree in your name, a harvest for your family</span></p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/adopt" className="group inline-flex items-center gap-3 rounded-full bg-emerald px-6 py-4 font-semibold text-ivory shadow-lg shadow-emerald/15 transition-all hover:-translate-y-0.5 hover:bg-leaf" data-testid="link-hero-adopt">
                {locale === 'ta' ? 'மரங்களைப் பாருங்கள்' : 'Browse trees'} <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
              </Link>
              <Link href="/how-it-works" className="inline-flex items-center gap-2 rounded-full border border-emerald/20 bg-card/75 px-6 py-4 font-semibold text-emerald transition-colors hover:border-emerald/50 hover:bg-card" data-testid="link-hero-how">
                {locale === 'ta' ? 'எப்படிச் செயல்படுகிறது' : 'How it works'}
              </Link>
            </div>
            <p className="mt-6 flex items-center gap-2 text-xs font-medium text-muted-foreground" data-testid="text-hero-counts">
              <Sparkles className="h-3.5 w-3.5 text-harvest" />
              {trees.isLoading || farms.isLoading ? (locale === 'ta' ? 'தோட்ட விவரங்கள் ஏற்றப்படுகின்றன…' : 'Opening the orchard gate…')
                : trees.isError || farms.isError ? (locale === 'ta' ? 'தற்போதைய மரங்களைப் பட்டியலில் பாருங்கள்' : 'Browse the catalogue for current trees')
                : locale === 'ta'
                  ? `${treeCount} ${treeCount === 1 ? 'மரம்' : 'மரங்கள்'} பட்டியலில் · ${farmCount} ${farmCount === 1 ? 'பண்ணை' : 'பண்ணைகள்'}`
                  : `${treeCount} ${treeCount === 1 ? 'tree' : 'trees'} listed · ${farmCount} ${farmCount === 1 ? 'farm' : 'farms'}`}
            </p>
          </motion.div>
        </div>
        <div className="relative mx-auto w-full max-w-3xl lg:ml-auto">
          <div className="absolute -inset-3 rotate-[-2deg] rounded-[2.5rem] border border-harvest/25 md:-inset-5" aria-hidden="true" />
          <figure className="relative overflow-hidden rounded-[2rem] bg-secondary shadow-2xl shadow-emerald/15 md:rounded-[2.5rem]">
            <img src={campaignPhoto} alt={locale === 'ta' ? 'குடும்பத்தினருக்கு பிக் மை ட்ரீ பழப்பெட்டியை வழங்கும் தோட்டக் குழு' : 'A family receiving a Pick My Tree fruit box from a farm team member'} className="aspect-[4/3] w-full object-cover" fetchPriority="high" decoding="async" />
            <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2" style={{ background: "linear-gradient(to top, rgba(10,46,36,0.82), rgba(10,46,36,0))" }} />
            <figcaption className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-4 p-5 text-ivory md:p-8">
              <div>
                <p className="eyebrow text-harvest">{locale === 'ta' ? 'ஒரு மரம் · ஒரு குடும்பப் பயணம்' : 'One tree · a family journey'}</p>
                <p className="mt-2 max-w-md font-display text-xl leading-snug md:text-2xl">{locale === 'ta' ? 'உங்கள் குடும்பத்துடன் வளரும் ஒரு கதை.' : 'A story that grows with your family.'}</p>
              </div>
              <span className="hidden shrink-0 rounded-2xl bg-ivory px-4 py-3 text-emerald shadow-lg sm:block">
                <span className="block font-display text-2xl leading-none">{treeCount > 0 ? treeCount : '500+'}</span>
                <span className="mt-1 block text-[10px] font-semibold uppercase tracking-wider text-emerald/70">trees listed</span>
              </span>
              <span className="hidden rounded-full border border-ivory/35 bg-emerald/35 px-3 py-2 text-[10px] font-medium text-ivory/85 backdrop-blur sm:block">
                {locale === 'ta' ? 'பிக் மை ட்ரீ பிரச்சாரப் புகைப்படம்' : 'Pick My Tree campaign photo'}
              </span>
            </figcaption>
          </figure>
        </div>
      </div>
      <p className="absolute bottom-5 right-6 max-w-[260px] text-right text-[10px] leading-relaxed text-muted-foreground/75 md:right-10" data-testid="text-hero-image-disclaimer">{locale === 'ta' ? 'பிரச்சாரப் புகைப்படம்; குறிப்பிட்ட பண்ணை, மரம் அல்லது அறுவடையைப் பதிவு செய்வதல்ல.' : 'Campaign photo; not a record of a particular farm, tree or harvest.'}</p>
    </section>
  );
}

function QuickMenu() {
  const items = [
    { href: '/adopt', icon: TreeDeciduous, t: 'Trees', d: 'Meet each tree by name' },
    { href: '/farms', icon: Tractor, t: 'Farms', d: 'Where your tree grows' },
    { href: '/how-it-works', icon: Route, t: 'How it works', d: 'Choose, follow, harvest' },
    { href: '/gift', icon: Gift, t: 'Gift a tree', d: 'For someone you love' },
  ];
  return (
    <div className="relative z-20 mx-auto -mt-2 max-w-7xl px-5 md:-mt-4 md:px-8">
      <nav aria-label="Explore" className="grid grid-cols-2 gap-px overflow-hidden rounded-[1.75rem] border border-border bg-border shadow-xl md:grid-cols-4">
        {items.map((it) => (
          <Link key={it.href} href={it.href} className="group flex flex-col gap-3 bg-card p-5 transition-colors hover:bg-secondary md:flex-row md:items-center md:p-6" data-testid={`link-quick-${it.href.slice(1)}`}>
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-emerald text-ivory transition-transform group-hover:scale-110 group-hover:bg-harvest"><it.icon className="h-5 w-5" /></span>
            <span className="min-w-0"><span className="flex items-center gap-1 font-display text-xl text-emerald">{it.t}<ArrowRight className="h-4 w-4 opacity-0 transition-all group-hover:translate-x-1 group-hover:opacity-100" /></span><span className="block text-sm text-muted-foreground">{it.d}</span></span>
          </Link>
        ))}
      </nav>
    </div>
  );
}

function TheIdea() {
  const { locale } = useSiteLanguage();
  return (
    <Section className="py-20 md:py-28">
      <div className="grid gap-10 lg:grid-cols-12 lg:items-center">
        <Reveal className="lg:col-span-7">
          <Eyebrow>The idea, in one breath</Eyebrow>
          <p className="mt-6 max-w-3xl font-display text-3xl font-light leading-snug text-emerald md:text-5xl">
            {translatePublicCopy('Adopt a tree. Get to know its farm, follow its seasons, and share in its harvest.', locale)}
          </p>
        </Reveal>
        <Reveal delay={0.15} className="lg:col-span-5">
          <div className="relative">
            <IllustrativeImage src={IMAGES.harvestHands} alt="Harvest basket imagery" className="aspect-[4/5] rotate-[1.5deg] rounded-[2rem] shadow-2xl transition-transform duration-700 hover:rotate-0" />
            <div className="absolute -bottom-6 -left-6 hidden rounded-2xl bg-harvest px-5 py-4 text-ivory shadow-xl md:block">
              <p className="font-display text-2xl">மா · கொய்யா · தென்னை</p>
              <p className="font-mono text-[10px] uppercase tracking-widest text-ivory/80">Mango · Guava · Coconut</p>
            </div>
          </div>
        </Reveal>
      </div>
    </Section>
  );
}

function LiveCatalogue() {
  const farms = useListPublicFarms();
  const trees = useListPublicTrees({});
  const farm = farms.data?.[0];
  const list = (trees.data ?? []).slice(0, 4);
  return (
    <section className="topo-bg border-y border-border/60">
      <Section className="py-12 md:py-16">
        <div className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
          <Reveal>
            <Eyebrow>Growing right now</Eyebrow>
            <h2 className="mt-4 max-w-3xl text-3xl font-light leading-tight text-emerald md:text-5xl">Walk the rows, <em className="text-harvest">tree by tree</em>.</h2>
          </Reveal>
          <Reveal delay={0.1} className="max-w-sm">
            <p className="text-muted-foreground">Every tree has its own page with its variety, farm, photos, harvest plans and current availability.</p>
          </Reveal>
        </div>

        <div className="mt-8 grid gap-4 lg:grid-cols-12">
          <Reveal className="lg:col-span-5">
            {farms.isLoading ? <Skeleton className="h-[360px] rounded-[2rem]" /> : farms.isError ? (
              <ErrorState message={errorMessage(farms.error)} onRetry={() => farms.refetch()} />
            ) : farm ? (
              <Link href="/farms" className="group relative block h-full min-h-[360px] overflow-hidden rounded-[2rem] bg-emerald text-ivory" data-testid={`card-home-farm-${farm.id}`}>
                <img src={farm.images?.[0]?.url ?? farm.image ?? IMAGES.farmLandscape} alt={farm.images?.[0]?.name ?? farm.name} className="absolute inset-0 h-full w-full object-cover transition-transform duration-[1.2s] group-hover:scale-105" />
                <div className="absolute inset-0 bg-gradient-to-t from-[hsl(160_62%_8%/0.95)] via-[hsl(160_62%_8%/0.35)] to-transparent" />
                <span className="absolute left-5 top-5 rounded-full bg-ivory px-3 py-1 font-mono text-[10px] uppercase tracking-wider text-emerald">The farm</span>
                {(farm.images?.[0]?.isIllustrative || !(farm.images?.[0]?.url ?? farm.image)) && <span className="absolute right-5 top-5 rounded-full bg-emerald/80 px-3 py-1 text-[10px] text-ivory">Orchard image</span>}
                <div className="absolute inset-x-0 bottom-0 p-7">
                  <p className="flex items-center gap-1.5 text-sm text-ivory/75"><MapPin className="h-4 w-4" />{farm.location ? `${farm.location}, ` : ''}{farm.district}</p>
                  <h3 className="mt-2 font-display text-4xl font-light md:text-5xl">{farm.name}</h3>
                  <p className="mt-3 line-clamp-3 text-ivory/80">{farm.description}</p>
                  <div className="mt-5 flex flex-wrap items-center gap-4 font-mono text-xs text-ivory/70">
                    {farm.areaAcres !== undefined && <span>{farm.areaAcres} acres</span>}
                    {farm.treeCount !== undefined && <span>{farm.treeCount} trees listed</span>}
                    <span className="ml-auto inline-flex items-center gap-1.5 font-sans text-sm font-semibold text-harvest">Explore the farm <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" /></span>
                  </div>
                </div>
              </Link>
            ) : (
              <div className="flex h-full min-h-[300px] flex-col justify-end rounded-[2rem] bg-secondary p-8"><h3 className="font-display text-3xl text-emerald">Explore our growing region.</h3><Link href="/farms" className="mt-4 font-semibold text-harvest" data-testid="link-home-farms-empty">See our farms</Link></div>
            )}
          </Reveal>

          <div className="grid gap-4 sm:grid-cols-2 lg:col-span-7">
            {trees.isLoading ? [0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-60 rounded-[1.5rem]" />) : trees.isError ? (
              <div className="sm:col-span-2"><ErrorState message={errorMessage(trees.error)} onRetry={() => trees.refetch()} /></div>
            ) : list.length === 0 ? (
              <div className="rounded-[1.5rem] border border-border bg-card p-8 sm:col-span-2"><p className="font-display text-2xl text-emerald">Find a tree with our team.</p><p className="mt-2 text-muted-foreground">Tell us what you are looking for, or explore how adoption works.</p></div>
            ) : list.map((t, i) => (
              <Reveal key={t.id} delay={i * 0.06}>
                <Link href={`/adopt/${t.id}`} className="group block overflow-hidden rounded-[1.5rem] border border-border bg-card transition-all duration-300 hover:-translate-y-1 hover:border-leaf hover:shadow-lg" data-testid={`card-home-tree-${t.id}`}>
                  <div className="relative aspect-[16/10] overflow-hidden bg-secondary">
                    <img src={t.images?.[0]?.url ?? t.image ?? SPECIES.find((s) => s.key === t.species)?.image ?? IMAGES.heroOrchard} alt={t.images?.[0]?.name ?? `${t.species} imagery`} className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-105" loading="lazy" />
                    <span className="absolute left-3 top-3 rounded-full bg-card/90 px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider text-emerald backdrop-blur">{t.species}</span>
                    {t.isSample && <span className="absolute right-3 top-3 rounded-full bg-harvest px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider text-ivory">Sample</span>}
                    {(t.images?.[0]?.isIllustrative || !(t.images?.[0]?.url ?? t.image)) && <span className="absolute bottom-3 right-3 rounded-full bg-card/90 px-2.5 py-1 text-[10px] text-emerald">Species image</span>}
                  </div>
                  <div className="flex items-end justify-between gap-3 p-5">
                    <div className="min-w-0">
                      <p className="font-mono text-xs text-harvest">{t.treeCode}</p>
                      <h3 className="mt-1 truncate font-display text-2xl text-emerald">{t.name}</h3>
                      <p className="truncate text-sm text-muted-foreground">{t.variety} · {t.farmName}</p>
                    </div>
                    <ArrowUpRight className="h-5 w-5 shrink-0 text-emerald transition-transform group-hover:rotate-45" />
                  </div>
                </Link>
              </Reveal>
            ))}
            <Link href="/adopt" className="group flex items-center justify-between rounded-[1.5rem] bg-emerald px-6 py-5 font-semibold text-ivory transition-colors hover:bg-leaf sm:col-span-2" data-testid="link-home-all-trees">
              {trees.data ? `See all ${trees.data.length} trees` : 'See all trees'} <ArrowRight className="h-5 w-5 transition-transform group-hover:translate-x-1" />
            </Link>
          </div>
        </div>
      </Section>
    </section>
  );
}

function Species() {
  const trees = useListPublicTrees({});
  const { locale } = useSiteLanguage();
  const count = (k: string) => (trees.data ?? []).filter((t) => t.species === k).length;
  return (
    <Section>
      <Reveal>
        <Eyebrow>Three rhythms of fruit</Eyebrow>
        <h2 className="mt-4 max-w-3xl text-4xl font-light leading-tight text-emerald md:text-6xl">Choose the tree whose season suits your family.</h2>
      </Reveal>
      <div className="mt-14 grid gap-6 md:grid-cols-12">
        {SPECIES.map((s, i) => (
          <Reveal key={s.key} delay={i * 0.1} className={i === 0 ? 'md:col-span-6 md:row-span-2' : 'md:col-span-6'}>
            <Link href={`/adopt?species=${s.key}`} className="group block h-full" data-testid={`link-species-${s.key.toLowerCase()}`}>
              <div className="relative h-full overflow-hidden rounded-[2rem] bg-emerald">
                <IllustrativeImage src={s.image} alt={`${s.key} species imagery`} labelPosition="top-left"
                  className={i === 0 ? 'aspect-[4/5] md:aspect-auto md:h-full md:min-h-[640px]' : 'aspect-[16/10]'}
                  imgClassName="transition-transform duration-[1.2s] group-hover:scale-105" />
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[hsl(160_62%_8%/0.9)] via-transparent to-transparent" />
                <div className="absolute inset-x-0 bottom-0 p-6 text-ivory md:p-8">
                  <div className="flex items-end justify-between gap-4">
                    <div>
                      {locale === 'en' && <p className="font-display text-lg text-harvest">{s.tamil}</p>}
                      <h3 className="font-display text-4xl font-light md:text-5xl">{locale === 'ta' ? s.tamil : s.key}</h3>
                    </div>
                    <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-ivory text-emerald transition-transform group-hover:rotate-45"><ArrowUpRight className="h-5 w-5" /></span>
                  </div>
                  <p className="mt-3 max-w-md text-sm text-ivory/80">{translatePublicCopy(s.line, locale)}</p>
                  <p className="mt-3 font-mono text-[11px] uppercase tracking-widest text-ivory/60" data-testid={`text-species-count-${s.key.toLowerCase()}`}>
                    {translatePublicCopy(s.season, locale)}{trees.data ? locale === 'ta' ? ` · ${count(s.key)} மரங்கள்` : ` · ${count(s.key)} listed` : ''}
                  </p>
                </div>
              </div>
            </Link>
          </Reveal>
        ))}
      </div>
    </Section>
  );
}

function HarvestChoices() {
  const kinds = [
    { icon: Package, t: 'A fixed quantity', d: 'Your plan names a set amount of fruit, in kilograms or nuts, from your tree’s season.' },
    { icon: TreeDeciduous, t: 'The full actual harvest', d: 'Whatever your tree truly yields that season, weighed or counted. Good years and lean years alike.' },
    { icon: Truck, t: 'Delivered, collected or sold', d: 'Depending on the plan, take your fruit home, collect it at the farm, or have it sold and settled to you.' },
  ];
  return (
    <section className="ring-lines relative overflow-hidden bg-emerald text-ivory">
      <div className="mx-auto max-w-7xl px-5 py-12 md:px-8 md:py-16">
        <Reveal>
          <p className="eyebrow text-harvest">Harvest choices</p>
          <h2 className="mt-4 max-w-4xl text-3xl font-light leading-tight md:text-5xl">What comes back from your tree is written down before you begin.</h2>
        </Reveal>
        <div className="mt-8 grid gap-px overflow-hidden rounded-[1.5rem] bg-ivory/15 md:grid-cols-3">
          {kinds.map((k, i) => (
            <Reveal key={k.t} delay={i * 0.08} className="group bg-emerald p-6 transition-colors hover:bg-[hsl(160_55%_18%)] md:p-7">
              <k.icon className="h-7 w-7 text-harvest transition-transform duration-500 group-hover:-translate-y-1" strokeWidth={1.4} />
              <h3 className="mt-4 font-display text-2xl font-light md:text-3xl">{k.t}</h3>
              <p className="mt-2 leading-relaxed text-ivory/75">{k.d}</p>
            </Reveal>
          ))}
        </div>
        <Reveal delay={0.2}>
          <p className="mt-6 flex max-w-3xl items-start gap-3 text-sm text-ivory/70">
            <Scale className="mt-0.5 h-5 w-5 shrink-0 text-harvest" />
            Harvest yields vary with weather and season. Sale proceeds also depend on market prices and applicable costs. Review your scheme’s quantities, fulfilment and shortfall terms before choosing.
          </p>
        </Reveal>
      </div>
    </section>
  );
}

function WhatComesWithIt() {
  const reducedMotion = useReducedMotion();
  const trees = useListPublicTrees({});
  const featuredTree = trees.data?.find((tree) => {
    const image = tree.images?.[0];
    return Boolean((image?.url ?? tree.image) && !image?.isIllustrative);
  });
  const featuredImage = featuredTree?.images?.[0]?.url ?? featuredTree?.image;
  const isRealTreeImage = Boolean(featuredImage);

  return (
    <section className="topo-bg overflow-hidden border-y border-border/60">
      <Section className="py-20 md:py-28">
        <div className="grid gap-12 lg:grid-cols-12 lg:items-center">
          <Reveal className="lg:col-span-5">
            <div className="relative">
              {trees.isLoading ? (
                <Skeleton className="aspect-[4/5] rounded-[2rem]" />
              ) : trees.isError || !featuredImage ? (
                <IllustrativeImage src={IMAGES.harvestHands} alt="Illustrative harvest basket imagery" className="aspect-[4/5] rounded-[2rem] shadow-xl" />
              ) : (
                <figure className="group relative aspect-[4/5] overflow-hidden rounded-[2rem] bg-secondary shadow-xl">
                  <img src={featuredImage} alt={`${featuredTree?.name ?? 'Listed tree'} at ${featuredTree?.farmName ?? 'its farm'}`} className={`h-full w-full object-cover ${reducedMotion ? '' : 'transition-transform duration-1000 group-hover:scale-[1.04]'}`} loading="lazy" decoding="async" />
                  <figcaption className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[hsl(160_62%_8%/0.9)] to-transparent px-6 pb-6 pt-20 text-ivory">
                    <span className="inline-flex items-center gap-2 rounded-full bg-ivory/15 px-3 py-1.5 text-xs backdrop-blur">
                      <MapPin className="h-3.5 w-3.5 text-harvest" />
                      {featuredTree?.treeCode} · {featuredTree?.farmName}
                    </span>
                    <p className="mt-3 font-display text-3xl">{featuredTree?.name}</p>
                    <p className="mt-1 text-sm text-ivory/75">{featuredTree?.variety} {featuredTree?.species}</p>
                  </figcaption>
                </figure>
              )}
              {isRealTreeImage && (
                <div className="absolute -bottom-5 -right-4 hidden rotate-2 rounded-2xl border border-border bg-card px-5 py-4 shadow-lg sm:block">
                  <p className="font-mono text-[10px] uppercase tracking-widest text-leaf">A listed tree</p>
                  <p className="mt-1 font-display text-xl text-emerald">Name, farm, season.</p>
                </div>
              )}
            </div>
          </Reveal>
          <div className="lg:col-span-7">
            <Reveal>
              <Eyebrow>Clear before you choose</Eyebrow>
              <h2 className="mt-4 max-w-2xl text-4xl font-light leading-tight text-emerald md:text-6xl">The details belong to the tree, not the fine print.</h2>
              <p className="mt-5 max-w-2xl text-muted-foreground md:text-lg">Open a listed tree to compare the plans currently offered for it. Each plan sets out its harvest quantity or yield basis, fulfilment and applicable terms.</p>
            </Reveal>
            <div className="mt-9 divide-y divide-border border-y border-border">
              <Reveal delay={0.08}>
                <div className="flex gap-5 py-6">
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-secondary text-emerald"><Scale className="h-5 w-5" /></span>
                  <div>
                    <h3 className="font-display text-2xl text-emerald">Compare the plan, tree by tree</h3>
                    <p className="mt-1 leading-relaxed text-muted-foreground">Review each available option’s harvest basis, delivery or collection details, and shortfall terms before deciding.</p>
                  </div>
                </div>
              </Reveal>
              <Reveal delay={0.14}>
                <div className="flex gap-5 py-6">
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-secondary text-emerald"><BadgeCheck className="h-5 w-5" /></span>
                  <div>
                    <h3 className="font-display text-2xl text-emerald">Order checked at checkout</h3>
                    <p className="mt-1 leading-relaxed text-muted-foreground">The server verifies the submitted order against current details before it is confirmed. An adoption certificate is available for the tree you adopt.</p>
                  </div>
                </div>
              </Reveal>
              <Reveal delay={0.2}>
                <div className="flex gap-5 py-6">
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-secondary text-emerald"><Gift className="h-5 w-5" /></span>
                  <div>
                    <h3 className="font-display text-2xl text-emerald">A gift can share a tree</h3>
                    <p className="mt-1 leading-relaxed text-muted-foreground">Choose a yield-based gift or a shared-tree entitlement. Each recipient gets an individual QR for their gift; a shared gift is not exclusive ownership of the tree.</p>
                  </div>
                </div>
              </Reveal>
            </div>
            <Reveal delay={0.24}>
              <div className="mt-7 flex flex-col gap-4 rounded-2xl bg-emerald p-5 text-ivory sm:flex-row sm:items-center sm:justify-between sm:p-6">
                <div className="flex items-center gap-4">
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-ivory/10 text-harvest"><QrCode className="h-6 w-6" /></span>
                  <div>
                    <p className="font-display text-xl">Make it a thoughtful gift</p>
                    <p className="text-sm text-ivory/70">Yield-based or shared-tree options</p>
                  </div>
                </div>
                <Link href="/gift" className="inline-flex shrink-0 items-center gap-2 rounded-full bg-harvest px-5 py-3 text-sm font-semibold text-ivory transition-transform hover:-translate-y-0.5" data-testid="link-feature-gift">Explore gifting <ArrowRight className="h-4 w-4" /></Link>
              </div>
            </Reveal>
          </div>
        </div>
      </Section>
    </section>
  );
}

function Journey() {
  const steps = [
    { n: '01', t: 'Choose', d: 'Browse trees by species and farm. Open a tree to read its plans and full terms.' },
    { n: '02', t: 'Follow', d: 'Through the season, your tree’s record collects care notes and photos from the farm.' },
    { n: '03', t: 'Harvest', d: 'The fruit is picked, weighed or counted, and handled the way your plan describes.' },
  ];
  return (
    <Section>
      <div className="grid gap-12 lg:grid-cols-12">
        <Reveal className="lg:col-span-4">
          <Eyebrow>A season together</Eyebrow>
          <h2 className="mt-4 text-4xl font-light leading-tight text-emerald md:text-5xl">From first look to first fruit.</h2>
          <Link href="/how-it-works" className="mt-8 inline-flex items-center gap-2 rounded-full border border-emerald px-6 py-3 font-semibold text-emerald transition-colors hover:bg-emerald hover:text-ivory" data-testid="link-journey-more">The full journey <ArrowRight className="h-4 w-4" /></Link>
        </Reveal>
        <ol className="relative space-y-10 border-l border-leaf/30 pl-8 lg:col-span-8">
          {steps.map((s, i) => (
            <Reveal key={s.n} delay={i * 0.1}>
              <li className="relative">
                <span className="absolute -left-[2.6rem] top-1 flex h-5 w-5 items-center justify-center rounded-full bg-harvest ring-4 ring-background" />
                <span className="font-mono text-sm text-harvest">{s.n}</span>
                <h3 className="mt-1 font-display text-4xl font-light text-emerald">{s.t}</h3>
                <p className="mt-2 max-w-xl leading-relaxed text-muted-foreground">{s.d}</p>
              </li>
            </Reveal>
          ))}
        </ol>
      </div>
    </Section>
  );
}

function Region() {
  return (
    <section className="relative">
      <IllustrativeImage src={IMAGES.farmLandscape} alt="Orchard landscape imagery" className="h-[70vh] min-h-[460px]" />
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[hsl(160_62%_8%/0.85)] via-[hsl(160_62%_8%/0.4)] to-transparent" />
      <div className="absolute inset-0 mx-auto flex max-w-7xl items-center px-5 md:px-8">
        <Reveal className="max-w-xl text-ivory">
          <p className="eyebrow text-harvest">Where it grows</p>
          <h2 className="mt-4 text-4xl font-light leading-tight md:text-6xl">Red soil, hill wind, and the Madurai–Dindigul orchard belt.</h2>
          <p className="mt-5 text-ivory/80">Each farm page shows its trees, photos and general area, so you know where your fruit comes from.</p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Link href="/farms" className="inline-flex items-center gap-2 rounded-full bg-ivory px-6 py-3 font-semibold text-emerald transition-transform hover:-translate-y-0.5" data-testid="link-region-farms">Visit the farms <ArrowRight className="h-4 w-4" /></Link>
            <Link href="/gift" className="inline-flex items-center gap-2 rounded-full border border-ivory/50 px-6 py-3 font-semibold text-ivory hover:bg-ivory/10" data-testid="link-region-gift">Gift a tree</Link>
          </div>
        </Reveal>
      </div>
    </section>
  );
}


const VARIETY_NOTES: Record<string, string> = {
  'Palamani': 'A beloved Tamil Nadu table mango, sweet and fragrant.',
  'Imam Pasand': 'The king of mangoes — rich, honeyed, unforgettable.',
  'Kallamai': 'A hardy local favourite from the Dindigul belt.',
  'Senthooram': 'Blushing skin, deep colour, generous sweetness.',
  'Kaasalattu': 'A cherished native variety, full of character.',
};

function TrustStrip() {
  const items = [
    'Bhairava Farms · Saminathapuram, Natham, Dindigul',
    '500 mango trees · 5 varieties',
    'PAN India delivery — charges at actuals',
    'Certificate with QR verification',
    'Farm visits with every plan',
    'Share the harvest, share the joy',
  ];
  return (
    <div className="border-y border-emerald/10 bg-emerald text-ivory" aria-label="Pick My Tree highlights">
      <ul className="mx-auto flex max-w-7xl flex-wrap items-center justify-center gap-x-8 gap-y-2 px-5 py-3.5 md:px-8">
        {items.map((t) => (
          <li key={t} className="flex items-center gap-2 text-[13px] font-medium">
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-harvest" />{t}
          </li>
        ))}
      </ul>
    </div>
  );
}

function VarietyShowcase() {
  const trees = useListPublicTrees({});
  const counts = new Map<string, number>();
  for (const t of trees.data ?? []) if (!t.isSample && t.variety) counts.set(t.variety, (counts.get(t.variety) ?? 0) + 1);
  const varieties = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 5);
  if (!trees.isLoading && varieties.length === 0) return null;
  return (
    <section className="topo-bg border-y border-border/60">
      <Section className="py-14 md:py-20">
        <div className="flex flex-col justify-between gap-5 md:flex-row md:items-end">
          <Reveal>
            <Eyebrow>Five varieties, one orchard</Eyebrow>
            <h2 className="mt-4 max-w-3xl text-3xl font-light leading-tight text-emerald md:text-5xl">Bhairava Farms mango, <em className="text-harvest">variety by variety</em>.</h2>
          </Reveal>
          <Reveal delay={0.1} className="max-w-sm">
            <p className="text-muted-foreground">100 trees of each variety at Saminathapuram, Natham, Dindigul. Tap a variety to meet its trees.</p>
          </Reveal>
        </div>
        <div className="mt-9 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {trees.isLoading ? [0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-64 rounded-[1.75rem]" />)
            : varieties.map(([v, n], i) => (
              <Reveal key={v} delay={i * 0.07} className={i === 0 ? 'sm:col-span-2 lg:col-span-1' : ''}>
                <Link href={`/adopt?variety=${encodeURIComponent(v)}`} data-testid={`link-variety-${v.toLowerCase().replace(/\s+/g, '-')}`}
                  className="variety-card group relative block h-full overflow-hidden rounded-[1.75rem] bg-emerald text-ivory shadow-lg transition-all duration-300 hover:-translate-y-1.5 hover:shadow-2xl">
                  <img src={IMAGES.mango} alt="Mango species imagery" loading="lazy" className="absolute inset-0 h-full w-full object-cover opacity-70 transition-transform duration-[1.2s] group-hover:scale-110" />
                  <div className="absolute inset-0 bg-gradient-to-t from-[hsl(160_62%_7%/0.94)] via-[hsl(160_62%_10%/0.35)] to-transparent" />
                  <span className="absolute right-4 top-4 rounded-full bg-ivory px-3 py-1 font-mono text-[11px] font-semibold text-emerald">{n} trees</span>
                  <span className="absolute left-4 top-4 rounded-full bg-emerald/70 px-2.5 py-1 text-[10px] text-ivory backdrop-blur">Species image</span>
                  <div className="relative flex min-h-64 flex-col justify-end p-5">
                    <h3 className="font-display text-3xl font-light leading-tight">{v}</h3>
                    <p className="mt-2 text-sm leading-relaxed text-ivory/80">{VARIETY_NOTES[v] ?? 'A mango variety from Bhairava Farms.'}</p>
                    <span className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-harvest">Meet these trees <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" /></span>
                  </div>
                </Link>
              </Reveal>
            ))}
        </div>
        <Reveal delay={0.15}>
          <p className="mt-6 flex items-start gap-2.5 text-sm text-muted-foreground">
            <ShieldCheck className="mt-0.5 h-4.5 w-4.5 shrink-0 text-leaf" />
            Bhairava Farms is listed now; farm and tree verification (photos, authority evidence, inspection) is in progress, and adoptions open after verification. Prices and plans below are published for review.
          </p>
        </Reveal>
      </Section>
    </section>
  );
}

function PlanTeaser() {
  const plans = [
    { name: 'Mango Season Plan', price: '₹5,999', line: '50 kg of selected mangoes from your tree, one season', perks: ['1 farm visit', 'PAN India delivery at actuals'], featured: false },
    { name: 'Mango Full Harvest Plan', price: '₹14,999', line: 'The entire harvest of your tree, one season', perks: ['2 farm visits', 'Surplus-sale option', 'Most loved'], featured: true },
    { name: 'Mango Two-Season Plan', price: '₹24,999', line: 'The entire harvest, two full seasons', perks: ['Unlimited visits by appointment', 'Surplus-sale option', '≈ ₹12,500 per season'], featured: false },
  ];
  return (
    <Section className="py-14 md:py-20">
      <Reveal className="mx-auto max-w-3xl text-center">
        <Eyebrow className="justify-center">Harvest plans</Eyebrow>
        <h2 className="mt-4 text-3xl font-light leading-tight text-emerald md:text-5xl">Three ways to bring <em className="text-harvest">your harvest</em> home.</h2>
        <p className="mt-4 text-muted-foreground">Take what your family needs, share with neighbours, gift a season — or sell the surplus locally and receive the net amount after expenses. No yield or amount is guaranteed; nature decides, we account transparently.</p>
      </Reveal>
      <div className="mt-10 grid items-stretch gap-5 md:grid-cols-3">
        {plans.map((pl, i) => (
          <Reveal key={pl.name} delay={i * 0.08} className="h-full">
            <article className={pl.featured
              ? 'plan-teaser-featured relative flex h-full flex-col rounded-[1.75rem] p-7 text-ivory md:-my-3 md:py-10'
              : 'flex h-full flex-col rounded-[1.75rem] border border-border bg-card p-7 shadow-sm transition-all hover:-translate-y-1 hover:shadow-xl'}>
              {pl.featured && <span className="absolute -top-3.5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-harvest px-4 py-1.5 text-xs font-bold text-ivory shadow-lg">♥ Most loved</span>}
              <h3 className={`font-display text-2xl ${pl.featured ? 'text-ivory' : 'text-emerald'}`}>{pl.name}</h3>
              <p className="mt-4"><span className={`font-display text-5xl font-light ${pl.featured ? 'text-[#f0c677]' : 'text-emerald'}`}>{pl.price}</span></p>
              <p className={`mt-3 leading-relaxed ${pl.featured ? 'text-ivory/85' : 'text-muted-foreground'}`}>{pl.line}</p>
              <ul className="mt-5 flex-1 space-y-2.5">
                {pl.perks.map((perk) => (
                  <li key={perk} className={`flex items-center gap-2.5 text-sm font-medium ${pl.featured ? 'text-ivory/90' : 'text-foreground/80'}`}>
                    {perk.includes('Surplus') ? <Coins className="h-4 w-4 shrink-0 text-harvest" /> : <BadgeCheck className="h-4 w-4 shrink-0 text-leaf" />}{perk}
                  </li>
                ))}
              </ul>
              <Link href="/adopt" data-testid={`link-plan-teaser-${i}`}
                className={pl.featured
                  ? 'gold-cta mt-7 inline-flex items-center justify-center gap-2 rounded-full px-6 py-3.5 font-bold transition-transform hover:-translate-y-0.5'
                  : 'mt-7 inline-flex items-center justify-center gap-2 rounded-full bg-emerald px-6 py-3.5 font-semibold text-ivory transition-transform hover:-translate-y-0.5'}>
                Choose a tree <ArrowRight className="h-4 w-4" />
              </Link>
            </article>
          </Reveal>
        ))}
      </div>
      <Reveal delay={0.15}><p className="mt-7 text-center text-sm text-muted-foreground">Delivery charges are payable at actuals at delivery or pickup — never added at checkout.</p></Reveal>
    </Section>
  );
}

function GiftingDuo() {
  const cards = [
    { icon: HeartHandshake, href: '/gift', eyebrow: 'Return gifts', title: 'A gift that keeps growing', body: 'Weddings, housewarmings, baby showers — gift a mango season instead of something forgotten in a week. Your guests receive a certificate in their name and fruit from their own tree.', cta: 'Explore return gifts' },
    { icon: Building2, href: '/corporate-gifting', eyebrow: 'Corporate gifts', title: 'A grove in your company’s name', body: 'Festive gifting and CSR with a living story: named trees, certificates for every recipient, farm visits for your team, and harvests they can share.', cta: 'Explore corporate gifting' },
  ];
  return (
    <Section className="py-6 md:py-10">
      <div className="grid gap-5 md:grid-cols-2">
        {cards.map((c, i) => (
          <Reveal key={c.title} delay={i * 0.08}>
            <Link href={c.href} className="group relative block overflow-hidden rounded-[1.75rem] border border-harvest/25 bg-[hsl(42_55%_93%)] p-7 transition-all duration-300 hover:-translate-y-1 hover:shadow-xl md:p-9" data-testid={`link-gifting-${i}`}>
              <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-harvest text-ivory shadow-lg transition-transform group-hover:scale-110 group-hover:-rotate-6"><c.icon className="h-7 w-7" /></span>
              <p className="eyebrow mt-6 text-harvest">{c.eyebrow}</p>
              <h3 className="mt-2 font-display text-3xl font-light text-emerald">{c.title}</h3>
              <p className="mt-3 leading-relaxed text-foreground/75">{c.body}</p>
              <span className="mt-5 inline-flex items-center gap-2 font-semibold text-emerald">{c.cta} <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" /></span>
            </Link>
          </Reveal>
        ))}
      </div>
    </Section>
  );
}

function FaqTeaser() {
  const faqs = [
    ['Is the tree really mine?', 'Your adoption is recorded against one specific, coded tree — for example BHA-IMA-042 at Bhairava Farms. Your certificate carries the tree code and a QR anyone can verify. The land and tree remain the farm’s; the harvest rights in your plan are yours.'],
    ['What if my tree yields less one season?', 'Farming follows weather and flowering. Each plan states its shortfall terms before you choose — top-up from the same farm and variety where the plan promises it, otherwise credit or refund as written. We never guarantee a yield.'],
    ['How does delivery work?', 'Harvest is delivered PAN India in seasonal batches, or you can collect at the farm. Delivery charges are payable at actuals at the time of delivery or pickup — they are not added at checkout.'],
    ['Can I sell the surplus harvest?', 'On Full Harvest plans, yes: take what your family needs, and the remaining saleable harvest can be sold in the local market at the prevailing price. You receive the net amount after itemised expenses, with a sale statement. The amount varies and is never guaranteed.'],
    ['When do adoptions open?', 'Bhairava Farms is listed now and verification is in progress — real photos, authority evidence and tree inspection. Adoptions open once verification completes, so what you adopt is exactly what was checked.'],
  ];
  return (
    <Section className="py-14 md:py-20">
      <div className="grid gap-10 lg:grid-cols-12">
        <Reveal className="lg:col-span-4">
          <Eyebrow>Honest answers</Eyebrow>
          <h2 className="mt-4 text-3xl font-light leading-tight text-emerald md:text-5xl">Questions, answered plainly.</h2>
          <Link href="/faq" className="mt-7 inline-flex items-center gap-2 rounded-full border border-emerald px-6 py-3 font-semibold text-emerald transition-colors hover:bg-emerald hover:text-ivory" data-testid="link-home-faq">All questions <ArrowRight className="h-4 w-4" /></Link>
        </Reveal>
        <div className="space-y-3 lg:col-span-8">
          {faqs.map(([q, a], i) => (
            <Reveal key={q} delay={i * 0.05}>
              <details className="faq-item group rounded-[1.25rem] border border-border bg-card px-6 py-5 shadow-sm open:border-leaf/50" data-testid={`faq-home-${i}`}>
                <summary className="flex items-center justify-between gap-4 font-display text-xl text-emerald">{q}<ChevronDown className="faq-chevron h-5 w-5 shrink-0 text-harvest" /></summary>
                <p className="mt-3 leading-relaxed text-muted-foreground">{a}</p>
              </details>
            </Reveal>
          ))}
        </div>
      </div>
    </Section>
  );
}

function FinalCta() {
  return (
    <Section className="py-8 md:py-12">
      <Reveal>
        <div className="flex flex-col gap-5 rounded-[1.75rem] bg-harvest px-6 py-7 text-ivory sm:flex-row sm:items-center sm:justify-between md:px-10">
          <div>
            <h2 className="font-display text-2xl font-medium">Ready to choose your tree?</h2>
            <p className="mt-1 text-sm text-ivory/80">Compare the current plans before you decide.</p>
          </div>
          <Link href="/adopt" className="inline-flex shrink-0 items-center justify-center gap-2 rounded-full bg-emerald px-6 py-3 font-semibold transition-transform hover:-translate-y-0.5" data-testid="link-cta-trees">Browse available trees <ArrowRight className="h-4 w-4" /></Link>
        </div>
      </Reveal>
    </Section>
  );
}

export default function HomePage() {
  useSeo('Pick My Tree — Pick a tree, choose your plan', 'Explore mango, guava and coconut trees in Tamil Nadu. Follow each tree through the seasons, then compare its plan’s harvest options before checkout.');
  return (
    <MotionConfig reducedMotion="user">
      <div className="orchard-home">
        <div className="orchard-atmosphere" aria-hidden="true">
          <span className="orchard-sunwash" />
          <span className="orchard-canopy canopy-west" />
          <span className="orchard-canopy canopy-east" />
          <span className="orchard-soil-drift" />
          <span className="orchard-leaf leaf-one" />
          <span className="orchard-leaf leaf-two" />
          <span className="orchard-leaf leaf-three" />
          <span className="orchard-leaf leaf-four" />
          <span className="orchard-fruit fruit-one" />
          <span className="orchard-fruit fruit-two" />
          <span className="orchard-fruit fruit-three" />
        </div>
        <Hero />
        <QuickMenu />
        <div className="mt-8 md:mt-10"><TrustStrip /></div>
        <LiveCatalogue />
        <VarietyShowcase />
        <PlanTeaser />
        <HarvestChoices />
        <Journey />
        <GiftingDuo />
        <Species />
        <Region />
        <FaqTeaser />
        <FinalCta />
      </div>
    </MotionConfig>
  );
}
