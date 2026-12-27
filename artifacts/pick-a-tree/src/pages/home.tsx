import { Link } from 'wouter';
import { MotionConfig, motion, useReducedMotion } from 'framer-motion';
import { ArrowRight, BadgeCheck, Building2, ChevronDown, Gift, HeartHandshake, MapPin, ShieldCheck } from 'lucide-react';
import { useGetPublicHomeBanner, useListPublicFarms, useListPublicTrees } from '@workspace/api-client-react';
import { IMAGES, useSeo } from '@/lib/brand';
import { Eyebrow, Reveal, Section } from '@/components/site/bits';
import { useSiteLanguage } from '@/components/site/language';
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
  const content = bannerQuery.data ?? BASELINE_HOME_BANNER.data;
  // Landing hero is tree-focused by design; harvest options live on each tree's page.
  const words = locale === 'ta'
    ? ['மரத்தைத் தேர்ந்தெடுங்கள்.', 'பருவத்தைப் பின்தொடருங்கள்.', 'அறுவடையைப் பகிருங்கள்.']
    : ['Pick a tree.', 'Follow its seasons.', 'Share its harvest.'];
  const eyebrow = locale === 'ta' ? content.eyebrowTa : content.eyebrowEn;
  const description = locale === 'ta'
    ? 'பைரவா பண்ணையில் 500 மா மரங்கள் — ஐந்து வகைகள், ஒவ்வொன்றும் 100 மரங்கள். உங்கள் மரத்தைத் தேர்ந்தெடுத்து, அதன் பருவத்தைப் பின்தொடர்ந்து, அறுவடையைக் குடும்பத்துடன் பகிருங்கள்.'
    : '500 mango trees at Bhairava Farms — five varieties, 100 trees each. Choose your tree, follow its season, and share its harvest with your family.';

  return (
    <section className="home-hero relative overflow-hidden bg-background">
      <div className="absolute inset-0 hero-paper" aria-hidden="true" />
      <div className="relative mx-auto grid max-w-[1440px] items-center gap-6 px-5 pb-10 pt-8 md:px-10 md:pb-12 md:pt-10 xl:grid-cols-[0.92fr_1.08fr] xl:gap-10 xl:px-16">
        <div className="relative z-10 max-w-2xl">
          <motion.p initial={reducedMotion ? false : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.65, ease }} className="eyebrow mb-4 flex items-center gap-2 text-leaf">
            <MapPin className="h-3.5 w-3.5 text-harvest" /> {eyebrow}
          </motion.p>
          <h1 className="font-display text-[2.35rem] font-light leading-[1.06] tracking-[-0.04em] text-emerald sm:text-5xl xl:text-[4.25rem]" data-testid="text-home-hero-title">
            {words.map((w, i) => (
              <motion.span key={`${w}-${i}`} className="block" initial={reducedMotion ? false : { opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.75, delay: reducedMotion ? 0 : 0.08 + i * 0.12, ease }}>
                {i === 1 ? <em className="font-light text-harvest">{w}</em> : w}
              </motion.span>
            ))}
          </h1>
          <motion.div initial={reducedMotion ? false : { opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, delay: 0.28, ease }}>
            <p className="mt-5 max-w-xl text-base leading-7 text-ivory/80 md:text-lg">{description}</p>
            <p className="mt-3 font-display text-xl text-ivory">உங்கள் பெயரில் ஒரு மரம் <span className="text-harvest">·</span> <span className="text-base text-ivory/70">a tree in your name, a harvest for your family</span></p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link href="/adopt" className="gold-cta group inline-flex items-center gap-3 rounded-full px-7 py-3.5 font-bold transition-all hover:-translate-y-0.5" data-testid="link-hero-adopt">
                {locale === 'ta' ? 'உங்கள் மரத்தைத் தேர்ந்தெடுங்கள்' : 'Choose your tree'} <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
              </Link>
              <Link href="/how-it-works" className="inline-flex items-center gap-2 rounded-full border border-ivory/35 px-7 py-3.5 font-semibold text-ivory transition-colors hover:border-ivory/70 hover:bg-ivory/10" data-testid="link-hero-how">
                {locale === 'ta' ? 'எப்படிச் செயல்படுகிறது' : 'How it works'}
              </Link>
            </div>
            <p className="mt-5 flex items-center gap-2 text-xs font-medium text-ivory/65" data-testid="text-hero-counts">
              <BadgeCheck className="h-3.5 w-3.5 text-harvest" />
              {trees.isLoading || farms.isLoading ? (locale === 'ta' ? 'தோட்ட விவரங்கள் ஏற்றப்படுகின்றன…' : 'Opening the orchard gate…')
                : trees.isError || farms.isError ? (locale === 'ta' ? 'தற்போதைய மரங்களைப் பட்டியலில் பாருங்கள்' : 'Browse the catalogue for current trees')
                : locale === 'ta'
                  ? `${treeCount} ${treeCount === 1 ? 'மரம்' : 'மரங்கள்'} பட்டியலில் · ${farmCount} ${farmCount === 1 ? 'பண்ணை' : 'பண்ணைகள்'}`
                  : `${treeCount} ${treeCount === 1 ? 'tree' : 'trees'} listed · ${farmCount} ${farmCount === 1 ? 'farm' : 'farms'}`}
            </p>
          </motion.div>
        </div>
        <div className="relative mx-auto w-full max-w-3xl lg:ml-auto">
          <div className="absolute -inset-2 rounded-[2rem] border border-harvest/40" aria-hidden="true" />
          <figure className="relative overflow-hidden rounded-[1.6rem] bg-secondary shadow-2xl shadow-black/50">
            <img src={campaignPhoto} alt={locale === 'ta' ? 'குடும்பத்தினருக்கு பிக் மை ட்ரீ பழப்பெட்டியை வழங்கும் தோட்டக் குழு' : 'A family receiving a Pick My Tree fruit box from a farm team member'} className="aspect-[16/10] w-full object-cover xl:aspect-[4/3]" fetchPriority="high" decoding="async" />
            <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2" style={{ background: "linear-gradient(to top, rgba(10,46,36,0.82), rgba(10,46,36,0))" }} />
            <figcaption className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-4 p-5 text-ivory md:p-6">
              <div>
                <p className="eyebrow text-harvest">{locale === 'ta' ? 'ஒரு மரம் · ஒரு குடும்பப் பயணம்' : 'One tree · a family journey'}</p>
                <p className="mt-1.5 max-w-md font-display text-xl leading-snug">{locale === 'ta' ? 'உங்கள் குடும்பத்துடன் வளரும் ஒரு கதை.' : 'A story that grows with your family.'}</p>
              </div>
              <span className="hidden shrink-0 rounded-2xl bg-ivory px-4 py-3 text-emerald shadow-lg sm:block">
                <span className="block font-display text-2xl leading-none">{treeCount > 0 ? treeCount : '500+'}</span>
                <span className="mt-1 block text-[10px] font-semibold uppercase tracking-wider text-emerald/70">trees listed</span>
              </span>
            </figcaption>
          </figure>
          <p className="mt-3 text-right text-[10px] leading-relaxed text-ivory/45" data-testid="text-hero-image-disclaimer">{locale === 'ta' ? 'பிரச்சாரப் புகைப்படம்; குறிப்பிட்ட பண்ணை, மரம் அல்லது அறுவடையைப் பதிவு செய்வதல்ல.' : 'Campaign photo; not a record of a particular farm, tree or harvest.'}</p>
        </div>
      </div>
    </section>
  );
}

function TrustStrip() {
  const items = [
    'Bhairava Farms · Saminathapuram, Natham, Dindigul',
    '500 mango trees · 5 varieties',
    'PAN India delivery — charges at actuals',
    'Certificate with QR verification',
  ];
  return (
    <div className="border-y border-emerald/10 bg-emerald text-ivory" aria-label="Pick My Tree highlights">
      <ul className="mx-auto flex max-w-7xl flex-wrap items-center justify-center gap-x-8 gap-y-1.5 px-5 py-3 md:px-8">
        {items.map((t) => (
          <li key={t} className="flex items-center gap-2 text-[13px] font-medium">
            <BadgeCheck className="h-3.5 w-3.5 shrink-0 text-harvest" />{t}
          </li>
        ))}
      </ul>
    </div>
  );
}

const VARIETY_NOTES: Record<string, string> = {
  'Palamani': 'A beloved Tamil Nadu table mango, sweet and fragrant.',
  'Imam Pasand': 'The king of mangoes — rich, honeyed, unforgettable.',
  'Kallamai': 'A hardy local favourite from the Dindigul belt.',
  'Senthooram': 'Blushing skin, deep colour, generous sweetness.',
  'Kaasalattu': 'A cherished native variety, full of character.',
};

function VarietyShowcase() {
  const trees = useListPublicTrees({});
  const counts = new Map<string, number>();
  for (const t of trees.data ?? []) if (!t.isSample && t.variety) counts.set(t.variety, (counts.get(t.variety) ?? 0) + 1);
  const varieties = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 5);
  if (!trees.isLoading && varieties.length === 0) return null;
  return (
    <section className="topo-bg border-b border-border/60">
      <Section className="py-10 md:py-14">
        <div className="flex flex-col justify-between gap-3 md:flex-row md:items-end">
          <Reveal>
            <Eyebrow>Five varieties, one orchard</Eyebrow>
            <h2 className="mt-3 max-w-3xl text-3xl font-light leading-tight text-emerald md:text-4xl">Bhairava Farms mango, <em className="text-harvest">variety by variety</em>.</h2>
          </Reveal>
          <Reveal delay={0.1} className="max-w-sm">
            <p className="text-sm text-muted-foreground">100 trees of each variety at Saminathapuram, Natham, Dindigul. Tap a variety to meet its trees.</p>
          </Reveal>
        </div>
        <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-5">
          {trees.isLoading ? [0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-40 rounded-[1.4rem]" />)
            : varieties.map(([v, n], i) => (
              <Reveal key={v} delay={i * 0.06} className={i === varieties.length - 1 ? 'col-span-2 lg:col-span-1' : ''}>
                <Link href={`/adopt?variety=${encodeURIComponent(v)}`} data-testid={`link-variety-${v.toLowerCase().replace(/\s+/g, '-')}`}
                  className="variety-card group relative block h-full overflow-hidden rounded-[1.4rem] bg-emerald text-ivory shadow-md transition-all duration-300 hover:-translate-y-1 hover:shadow-xl">
                  <img src={IMAGES.mango} alt="Mango species imagery" loading="lazy" className="absolute inset-0 h-full w-full object-cover opacity-70 transition-transform duration-[1.2s] group-hover:scale-110" />
                  <div className="absolute inset-0 bg-gradient-to-t from-[hsl(160_62%_7%/0.94)] via-[hsl(160_62%_10%/0.35)] to-transparent" />
                  <span className="absolute right-3 top-3 rounded-full bg-ivory px-2.5 py-0.5 font-mono text-[11px] font-semibold text-emerald">{n} trees</span>
                  <span className="absolute left-3 top-3 rounded-full bg-emerald/70 px-2 py-0.5 text-[10px] text-ivory backdrop-blur">Species image</span>
                  <div className="relative flex min-h-40 flex-col justify-end p-4">
                    <h3 className="font-display text-2xl font-light leading-tight">{v}</h3>
                    <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-ivory/80">{VARIETY_NOTES[v] ?? 'A mango variety from Bhairava Farms.'}</p>
                    <span className="mt-2.5 inline-flex items-center gap-1.5 text-[13px] font-semibold text-harvest">Meet these trees <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-1" /></span>
                  </div>
                </Link>
              </Reveal>
            ))}
        </div>
        <Reveal delay={0.12}>
          <p className="mt-5 flex items-start gap-2.5 text-[13px] text-muted-foreground">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-leaf" />
            Bhairava Farms is listed now; farm and tree verification (photos, authority evidence, inspection) is in progress, and adoptions open after verification.
          </p>
        </Reveal>
      </Section>
    </section>
  );
}

function HowAndGifting() {
  const steps = [
    { n: '01', t: 'Choose your tree', d: 'Pick a coded tree at Bhairava Farms and see its harvest options on its own page.' },
    { n: '02', t: 'Follow its season', d: 'Care notes and photos from the farm, a certificate with QR, and farm visits by appointment.' },
    { n: '03', t: 'Share the harvest', d: 'Fruit delivered PAN India or collected at the farm — share it with family and neighbours.' },
  ];
  return (
    <Section className="py-10 md:py-14">
      <Reveal>
        <Eyebrow>How it works</Eyebrow>
        <h2 className="mt-3 max-w-3xl text-3xl font-light leading-tight text-emerald md:text-4xl">From first look to <em className="text-harvest">first fruit</em>.</h2>
      </Reveal>
      <ol className="mt-6 grid gap-3 md:grid-cols-3">
        {steps.map((s, i) => (
          <Reveal key={s.n} delay={i * 0.07}>
            <li className="h-full rounded-[1.4rem] border border-border bg-card p-5 shadow-sm">
              <span className="font-mono text-sm text-harvest">{s.n}</span>
              <h3 className="mt-1.5 font-display text-2xl font-light text-emerald">{s.t}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{s.d}</p>
            </li>
          </Reveal>
        ))}
      </ol>
      <Reveal delay={0.15}>
        <div className="mt-4 flex flex-col gap-4 rounded-[1.4rem] bg-emerald p-5 text-ivory ring-1 ring-harvest/35 md:flex-row md:items-center md:p-6">
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-2 font-display text-2xl font-light"><Gift className="h-5 w-5 shrink-0 text-harvest" /> A gift that keeps growing</p>
            <p className="mt-1 text-sm leading-relaxed text-ivory/80">Return gifts for weddings and housewarmings, or a corporate grove in your company’s name — a certificate in their name, fruit from their own tree.</p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2.5">
            <Link href="/gift" className="gold-cta inline-flex items-center gap-2 rounded-full px-5 py-3 text-sm font-bold transition-transform hover:-translate-y-0.5" data-testid="link-gifting-return"><HeartHandshake className="h-4 w-4" /> Return gifts</Link>
            <Link href="/corporate-gifting" className="inline-flex items-center gap-2 rounded-full border border-ivory/40 px-5 py-3 text-sm font-semibold text-ivory transition-colors hover:bg-ivory/10" data-testid="link-gifting-corporate"><Building2 className="h-4 w-4" /> Corporate gifts</Link>
          </div>
        </div>
      </Reveal>
    </Section>
  );
}

function FaqTeaser() {
  const faqs = [
    ['Is the tree really mine?', 'Your adoption is recorded against one specific, coded tree — for example BHA-IMA-042 at Bhairava Farms. Your certificate carries the tree code and a QR anyone can verify. The land and tree remain the farm’s; the harvest rights you choose are yours.'],
    ['How does delivery work?', 'Harvest is delivered PAN India in seasonal batches, or you can collect at the farm. Delivery charges are payable at actuals at the time of delivery or pickup — they are not added at checkout.'],
    ['When do adoptions open?', 'Bhairava Farms is listed now and verification is in progress — real photos, authority evidence and tree inspection. Adoptions open once verification completes, so what you adopt is exactly what was checked.'],
  ];
  return (
    <section className="border-t border-border/60">
      <Section className="py-10 md:py-14">
        <div className="grid gap-6 lg:grid-cols-12">
          <Reveal className="lg:col-span-4">
            <Eyebrow>Honest answers</Eyebrow>
            <h2 className="mt-3 text-3xl font-light leading-tight text-emerald md:text-4xl">Questions, answered plainly.</h2>
            <Link href="/faq" className="mt-5 inline-flex items-center gap-2 rounded-full border border-emerald px-5 py-2.5 text-sm font-semibold text-emerald transition-colors hover:bg-emerald hover:text-ivory" data-testid="link-home-faq">All questions <ArrowRight className="h-4 w-4" /></Link>
          </Reveal>
          <div className="space-y-2.5 lg:col-span-8">
            {faqs.map(([q, a], i) => (
              <Reveal key={q} delay={i * 0.05}>
                <details className="faq-item group rounded-[1.1rem] border border-border bg-card px-5 py-4 shadow-sm open:border-leaf/50" data-testid={`faq-home-${i}`}>
                  <summary className="flex items-center justify-between gap-4 font-display text-lg text-emerald">{q}<ChevronDown className="faq-chevron h-5 w-5 shrink-0 text-harvest" /></summary>
                  <p className="mt-2.5 text-sm leading-relaxed text-muted-foreground">{a}</p>
                </details>
              </Reveal>
            ))}
          </div>
        </div>
      </Section>
    </section>
  );
}

function FinalCta() {
  return (
    <Section className="py-6 md:py-8">
      <Reveal>
        <div className="flex flex-col gap-4 rounded-[1.5rem] bg-emerald px-6 py-7 text-ivory ring-1 ring-harvest/35 sm:flex-row sm:items-center sm:justify-between md:px-9">
          <div>
            <h2 className="font-display text-2xl font-medium">Ready to choose your tree?</h2>
            <p className="mt-1 text-sm text-ivory/80">Meet the 500 Bhairava Farms mango trees, variety by variety.</p>
          </div>
          <Link href="/adopt" className="gold-cta inline-flex shrink-0 items-center justify-center gap-2 rounded-full px-6 py-3 font-bold transition-transform hover:-translate-y-0.5" data-testid="link-cta-trees">Choose your tree <ArrowRight className="h-4 w-4" /></Link>
        </div>
      </Reveal>
    </Section>
  );
}

export default function HomePage() {
  useSeo('Pick My Tree — A tree in your name', 'Explore mango trees at Bhairava Farms, Saminathapuram, Natham, Dindigul. Follow your tree through the seasons and share its harvest with your family.');
  return (
    <MotionConfig reducedMotion="user">
      <div className="orchard-home">
        <Hero />
        <TrustStrip />
        <VarietyShowcase />
        <HowAndGifting />
        <FaqTeaser />
        <FinalCta />
      </div>
    </MotionConfig>
  );
}
