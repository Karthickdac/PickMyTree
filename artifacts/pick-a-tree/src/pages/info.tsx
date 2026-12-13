import { Link, useParams } from 'wouter';
import { ArrowLeft, ArrowRight, BookOpen, Building2, Clock, Heart, Mail, MapPin, QrCode, Sprout, Tractor, TreeDeciduous } from 'lucide-react';
import { useListArticles, useListPublicFaqs, useListPublicFarms, useListPublicTrees } from '@workspace/api-client-react';
import { errorMessage, IMAGES, useSeo } from '@/lib/brand';
import { AvailabilityNote, EmptyState, ErrorState, Eyebrow, IllustrativeImage, PageHero, Reveal, Section, StatusPill } from '@/components/site/bits';
import { EnquiryForm } from '@/components/site/enquiry-form';
import { translatePublicCopy, useSiteLanguage } from '@/components/site/language';
import { Skeleton } from '@/components/ui/skeleton';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';

function Steps({ items }: { items: { t: string; d: string }[] }) {
  return (
    <ol className="relative border-l border-leaf/30 pl-8 md:pl-12">
      {items.map((s, i) => (
        <Reveal key={s.t} delay={i * 0.05}>
          <li className="relative pb-12 last:pb-0">
            <span className="absolute -left-[45px] flex h-9 w-9 items-center justify-center rounded-full bg-emerald font-mono text-xs text-ivory md:-left-[61px]">{String(i + 1).padStart(2, '0')}</span>
            <h3 className="font-display text-3xl text-emerald">{s.t}</h3>
            <p className="mt-2 max-w-2xl text-lg leading-relaxed text-muted-foreground">{s.d}</p>
          </li>
        </Reveal>
      ))}
    </ol>
  );
}

export function HowItWorksPage() {
  useSeo('How it works', 'From choosing a verified tree to a measured, reconciled harvest share — the full Pick My Tree journey.');
  return (
    <>
      <PageHero eyebrow="How it works" title="How tree adoption works"
        lede="Choose a tree, compare its harvest schemes and follow each step through harvest." image={IMAGES.mango} imageAlt="Mango species imagery" />
      <Section>
        <div className="grid gap-16 lg:grid-cols-12">
          <div className="lg:col-span-4"><Eyebrow>The journey</Eyebrow><h2 className="mt-4 text-4xl font-light text-emerald">Nine steps, each one recorded.</h2>
            <div className="mt-8"><AvailabilityNote>Compare each tree’s harvest choices, duration and total price before deciding.</AvailabilityNote></div>
          </div>
          <div className="lg:col-span-8">
            <Steps items={[
              { t: 'Discover your tree', d: 'Explore mango, guava and coconut trees by farm, variety and permanent tree code.' },
              { t: 'Compare schemes', d: 'Each scheme states term, fee, exact entitlement formula, deductions, risks and remedies — versioned, never edited after you accept.' },
              { t: 'Create a verified account', d: 'Your profile, delivery address and communication preferences in English or Tamil.' },
              { t: 'Reserve with a short hold', d: 'A time-limited hold prevents two families adopting the same exclusive tree.' },
              { t: 'Review and pay securely', d: 'Where online adoption is available, review the itemised total and agreement, then pay through Razorpay. Your order confirms the payment status.' },
              { t: 'Open your Tree Passport', d: 'A private record of identity, inspections, care and moderated field updates.' },
              { t: 'Follow the season', d: 'Flowering, fruit set, care tasks and any weather events, logged by people on the farm.' },
              { t: 'Harvest, weighed and reconciled', d: 'Gross quantity, grades and losses recorded; your allocation calculated using your scheme version.' },
              { t: 'Pickup or delivery', d: 'Fulfilment and acceptance, with support if anything falls short.' },
            ]} />
          </div>
        </div>
      </Section>
    </>
  );
}

export function FarmsPage() {
  const { locale } = useSiteLanguage();
  useSeo('Our farms', 'Explore orchards, growing regions and individually coded trees in the Madurai–Dindigul region.');
  const { data: farms, isLoading, isError, error, refetch } = useListPublicFarms();
  return (
    <>
      <PageHero eyebrow="Our farms" title={locale === 'ta'
        ? 'பண்ணைகள்'
        : 'Explore our farms'}
        lede="See farm regions, listed trees and orchard details." image={IMAGES.farmLandscape} imageAlt="Orchard landscape" />
      <Section>
        {isError ? <ErrorState message={errorMessage(error)} onRetry={() => refetch()} /> : isLoading ? (
          <div className="grid gap-6 md:grid-cols-2">{[0, 1].map((i) => <Skeleton key={i} className="h-72 rounded-[2rem]" />)}</div>
        ) : farms && farms.length > 0 ? (
          <div className="grid gap-8 md:grid-cols-2">
            {farms.map((f) => (
              <article key={f.id} className="overflow-hidden rounded-[2rem] border border-border bg-card" data-testid={`card-farm-${f.id}`}>
                {(f.images?.[0]?.url ?? f.image) && <div className="relative"><img src={f.images?.[0]?.url ?? f.image} alt={f.images?.[0]?.name ?? f.name} className="aspect-[16/9] w-full object-cover" />{f.images?.[0]?.isIllustrative && <span className="absolute bottom-3 left-3 rounded-full bg-card/85 px-2 py-0.5 text-[10px] text-soil">Orchard image</span>}</div>}
                {f.images && f.images.length > 1 && <div className="flex gap-1.5 overflow-x-auto px-7 pt-4">{f.images.slice(1, 6).map((img) => <img key={img.id} src={img.url} alt={img.name} className="h-14 w-20 shrink-0 rounded-lg object-cover" />)}</div>}
                <div className="p-7">
                  <div className="flex flex-wrap items-center gap-2"><p className="flex items-center gap-1.5 text-sm text-muted-foreground"><MapPin className="h-4 w-4" />{f.location ? `${f.location}, ` : ''}{f.district}</p></div>
                  <h3 className="mt-2 font-display text-3xl text-emerald">{f.name}</h3>
                  <p className="mt-3 leading-relaxed text-muted-foreground">{f.description}</p>
                  <div className="mt-5 flex flex-wrap items-center gap-4 font-mono text-xs text-muted-foreground">{f.areaAcres !== undefined && f.areaAcres > 0 && <span>{f.areaAcres} acres</span>}{f.treeCount !== undefined && <span>{f.treeCount} listed trees</span>}<Link href={`/farms/${f.id}`} className="font-sans text-sm font-semibold text-emerald underline underline-offset-4" data-testid={`link-farm-detail-${f.id}`}>Explore this farm</Link><Link href="/adopt" className="font-sans text-sm font-semibold text-emerald underline underline-offset-4" data-testid={`link-farm-trees-${f.id}`}>Browse trees</Link></div>
                  {f.practices && f.practices.length > 0 && <div className="mt-5 flex flex-wrap gap-2">{f.practices.map((p) => <span key={p} className="rounded-full bg-secondary px-3 py-1 text-xs font-medium text-emerald">{p}</span>)}</div>}
                </div>
              </article>
            ))}
          </div>
        ) : (
          <EmptyState icon={<Tractor className="h-6 w-6" />} title="No farm is listed right now." body="Farms appear here as soon as a farm manager lists them.">
            <Link href="/contact" className="rounded-full bg-emerald px-5 py-2.5 text-sm font-semibold text-ivory" data-testid="link-farm-partner">Own an orchard? Talk to us</Link>
          </EmptyState>
        )}
      </Section>
      <Section className="pt-0">
        <div className="mb-8 flex flex-col justify-between gap-4 rounded-[1.5rem] border border-border bg-card p-7 md:flex-row md:items-center" data-testid="panel-owner-access">
          <div><h3 className="font-display text-2xl text-emerald">Own or manage one of these farms?</h3><p className="mt-1 text-muted-foreground">Sign in with your verified mobile number to edit farm details, trees and photos. Editing needs a role granted by an administrator.</p></div>
          <Link href="/manage/farms" className="shrink-0 rounded-full bg-emerald px-6 py-3 text-center font-semibold text-ivory" data-testid="link-owner-manage">Manage farms</Link>
        </div>
        <div className="grid gap-6 md:grid-cols-3">
          {[['Authority', 'Owner or operator documentation, agreement validity and expiry alerts.'], ['Mapping', 'Zones, rows and blocks, with protected GPS that is never published exactly.'], ['People', 'Named farm manager, emergency contacts and a scoped field team.']].map(([t, d]) => (
            <div key={t} className="rounded-[1.5rem] bg-secondary/60 p-7"><h3 className="font-display text-2xl text-emerald">{t}</h3><p className="mt-2 text-muted-foreground">{d}</p></div>
          ))}
        </div>
      </Section>
    </>
  );
}

export function FarmDetailPage() {
  const { id = '' } = useParams<{ id: string }>();
  const { locale, t } = useSiteLanguage();
  const farmsQuery = useListPublicFarms();
  const treesQuery = useListPublicTrees({});
  const farm = farmsQuery.data?.find((entry) => entry.id === id);
  const trees = (treesQuery.data ?? []).filter((tree) => tree.farmId === id);
  const title = farm?.name ? `${farm.name} farm` : 'Farm profile';
  const description = farm?.description || 'Explore this Pick My Tree orchard and the trees currently listed from it.';
  useSeo(title, description.slice(0, 160));

  if (farmsQuery.isLoading) return <Section className="pt-8"><Skeleton className="h-10 w-1/2" /><Skeleton className="mt-6 h-80 rounded-[1.5rem]" /></Section>;
  if (farmsQuery.isError) return <Section><ErrorState message={errorMessage(farmsQuery.error)} onRetry={() => farmsQuery.refetch()} /></Section>;
  if (!farm) return <Section>
    <EmptyState icon={<Tractor className="h-6 w-6" />} title={t('This farm is not listed right now.')}
      body={t('Return to farms to explore the public orchard directory.')}>
      <Link href="/farms" className="rounded-full bg-emerald px-5 py-2.5 text-sm font-semibold text-ivory" data-testid="link-return-farms">{t('Return to farms')}</Link>
    </EmptyState>
  </Section>;

  const cover = farm.images?.[0];
  return <>
    <section className="border-b border-border/60 bg-background">
      <div className="mx-auto max-w-7xl px-5 pb-5 pt-5 md:px-8">
        <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <Link href="/" className="hover:text-emerald" data-testid="link-farm-home">{t('Home')}</Link>
          <span aria-hidden>/</span><Link href="/farms" className="hover:text-emerald" data-testid="link-farm-directory">{t('Our farms')}</Link>
          <span aria-hidden>/</span><span aria-current="page" className="font-medium text-emerald">{farm.name}</span>
        </nav>
      </div>
    </section>
    <Section className="grid items-start gap-8 pt-7 md:pt-10 lg:grid-cols-[1.1fr_0.9fr]">
      <div className="relative overflow-hidden rounded-[1.5rem] bg-secondary">
        {cover?.url || farm.image ? (
          <img src={cover?.url ?? farm.image} alt={cover?.name ?? farm.name} className="aspect-[4/3] w-full object-cover" width={1200} height={900} fetchPriority="high" data-testid={`img-farm-cover-${farm.id}`} />
        ) : (
          <IllustrativeImage src={IMAGES.farmLandscape} alt={t('Orchard landscape')} className="aspect-[4/3]" />
        )}
        {cover?.isIllustrative && <span className="absolute bottom-3 left-3 rounded-full bg-card/90 px-3 py-1.5 text-xs text-soil" data-testid="label-farm-illustrative">{t('Orchard image')}</span>}
      </div>
      <div className="pt-1">
        <Eyebrow>{t('Farm profile')}</Eyebrow>
        <h1 className="mt-3 font-display text-4xl leading-tight text-emerald md:text-5xl" data-testid="text-farm-title">{farm.name}</h1>
        <p className="mt-3 flex items-center gap-2 text-sm text-muted-foreground" data-testid="text-farm-location">
          <MapPin className="h-4 w-4 shrink-0 text-leaf" />{farm.location ? `${farm.location}, ` : ''}{farm.district}
        </p>
        <p className="mt-5 text-base leading-relaxed text-foreground/80" data-testid="text-farm-description">{farm.description}</p>
        <dl className="mt-7 grid grid-cols-2 gap-3">
          {farm.areaAcres !== undefined && farm.areaAcres > 0 && <div className="rounded-xl border border-border bg-card p-4"><dt className="eyebrow text-[10px] text-muted-foreground">{t('Orchard area')}</dt><dd className="mt-1 text-lg font-semibold text-emerald">{farm.areaAcres} {t('acres')}</dd></div>}
          <div className="rounded-xl border border-border bg-card p-4"><dt className="eyebrow text-[10px] text-muted-foreground">{t('Listed trees')}</dt><dd className="mt-1 text-lg font-semibold text-emerald">{treesQuery.isError ? '—' : trees.length}</dd></div>
        </dl>
        <a href="#farm-trees" className="mt-6 inline-flex items-center gap-2 rounded-full bg-emerald px-5 py-3 text-sm font-semibold text-ivory transition-opacity hover:opacity-90" data-testid="link-view-farm-trees">
          {t('See trees from this farm')}<ArrowRight className="h-4 w-4" />
        </a>
        {farm.practices?.length ? <div className="mt-7">
          <h2 className="text-sm font-semibold text-emerald">{t('Farm practices')}</h2>
          <ul className="mt-3 flex flex-wrap gap-2">{farm.practices.map((practice) => <li key={practice} className="rounded-full bg-secondary px-3 py-1.5 text-xs font-medium text-emerald">{practice}</li>)}</ul>
        </div> : null}
      </div>
    </Section>
    <Section id="farm-trees" className="pt-0">
      <div className="mb-7 flex flex-wrap items-end justify-between gap-3">
        <div><Eyebrow>{t('From this orchard')}</Eyebrow><h2 className="mt-2 font-display text-3xl text-emerald">{locale === 'ta' ? 'இந்தப் பண்ணையின் மரங்கள்' : `Trees from ${farm.name}`}</h2></div>
        <Link href="/adopt" className="inline-flex items-center gap-2 text-sm font-semibold text-emerald underline underline-offset-4" data-testid="link-full-catalogue">{t('Browse trees')}<ArrowRight className="h-4 w-4" /></Link>
      </div>
      {treesQuery.isError ? <ErrorState message={errorMessage(treesQuery.error)} onRetry={() => treesQuery.refetch()} />
        : treesQuery.isLoading ? <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{[0, 1, 2].map((index) => <Skeleton key={index} className="aspect-[4/3] rounded-[1.5rem]" />)}</div>
        : trees.length ? <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {trees.map((tree) => <Link key={tree.id} href={`/adopt/${tree.id}`} className="group overflow-hidden rounded-[1.5rem] border border-border bg-card transition-shadow hover:shadow-lg" data-testid={`card-farm-tree-${tree.id}`}>
            <div className="relative aspect-[4/3] overflow-hidden bg-secondary">
              {tree.images?.[0]?.url || tree.image ? <img src={tree.images?.[0]?.url ?? tree.image} alt={tree.images?.[0]?.name ?? tree.name} loading="lazy" width={900} height={675} className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]" />
                : <div className="flex h-full items-center justify-center"><TreeDeciduous className="h-16 w-16 text-leaf/50" strokeWidth={1} /></div>}
              {tree.images?.[0]?.isIllustrative && <span className="absolute bottom-3 left-3 rounded-full bg-card/90 px-3 py-1 text-[11px] text-soil">{t('Species & orchard imagery')}</span>}
            </div>
            <div className="p-5">
              <div className="flex flex-wrap items-center justify-between gap-2"><span className="font-mono text-xs text-harvest">{tree.treeCode}</span><StatusPill status={tree.status} /></div>
              <h3 className="mt-2 font-display text-2xl text-emerald">{tree.name}</h3>
              <p className="mt-1 text-sm text-muted-foreground">{tree.variety} · {tree.species}{tree.zone ? ` · ${tree.zone}` : ''}</p>
              {tree.description && <p className="mt-3 line-clamp-2 text-sm leading-relaxed text-muted-foreground">{tree.description}</p>}
              <span className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-emerald">{t('View tree details')}<ArrowRight className="h-4 w-4" /></span>
            </div>
          </Link>)}
        </div> : <EmptyState icon={<Sprout className="h-6 w-6" />} title={t('No trees are currently listed from this farm.')}
          body={t('Browse the full tree catalogue or contact the team with a question.')}>
          <Link href="/adopt" className="rounded-full bg-emerald px-5 py-2.5 text-sm font-semibold text-ivory" data-testid="link-empty-farm-catalogue">{t('Browse trees')}</Link>
          <Link href="/contact" className="rounded-full border border-emerald px-5 py-2.5 text-sm font-semibold text-emerald" data-testid="link-empty-farm-contact">{t('Contact')}</Link>
        </EmptyState>}
    </Section>
  </>;
}

export function PassportPage() {
  useSeo('Tree Passport', 'What the private Tree Passport records for every adopted Pick My Tree tree.');
  const rows = [
    ['Identity', 'Permanent tree code, species, variety, estimated age and registration photo set.'],
    ['Location', 'Farm and zone. Exact GPS is masked to protect the farm.'],
    ['Inspection', 'Dated condition and productive-stage assessments with the inspector role.'],
    ['Care log', 'Tasks and evidence with capture versus upload times, moderated before you see them.'],
    ['Season', 'Flowering, fruit set and readiness milestones, as they actually happen.'],
    ['Harvest', 'Measured quantities, grades, losses, and your reconciled allocation.'],
  ];
  return (
    <>
      <PageHero eyebrow="Tree Passport" title="What your Passport records"
        lede="A private record of tree identity, inspections, care and reviewed field updates." image={IMAGES.coconut} imageAlt="Coconut palm imagery" />
      <Section>
        <div className="grid gap-px overflow-hidden rounded-[2rem] border border-border bg-border md:grid-cols-2">
          {rows.map(([t, d], i) => (
            <Reveal key={t} delay={i * 0.04} className="bg-card p-8">
              <span className="font-mono text-xs text-harvest">{String(i + 1).padStart(2, '0')}</span>
              <h3 className="mt-3 font-display text-3xl text-emerald">{t}</h3>
              <p className="mt-2 text-muted-foreground">{d}</p>
            </Reveal>
          ))}
        </div>
        <div className="mt-10 flex flex-col items-start gap-5 rounded-[2rem] bg-emerald p-8 text-ivory md:flex-row md:items-center">
          <QrCode className="h-12 w-12 text-harvest" strokeWidth={1.25} />
          <p className="flex-1 text-lg">Your tree’s Passport becomes available in your portal once its adoption is active.</p>
          <Link href="/sign-in" className="rounded-full bg-harvest px-6 py-3 font-semibold" data-testid="link-passport-signup">Mobile sign-in</Link>
        </div>
      </Section>
    </>
  );
}

export function TransparencyPage() {
  useSeo('Transparency Centre', 'What Pick My Tree will and will not claim, and the gates that must be closed before launch.');
  const will = ['Show estimates and actual measured quantities separately', 'Record crop losses, rejects and retentions with reasons', 'Keep immutable versions of every scheme you accept', 'Correct mistakes with visible, dated correction entries', 'Distinguish species imagery from verified tree photographs'];
  const wont = ['Promise a yield, a return or a resale value', 'Transfer land or tree title', 'Publish generated photos as field evidence', 'List a farm or tree before it is verified', 'Make Nourish a condition of core care'];
  return (
    <>
      <PageHero eyebrow="Transparency" title="What we verify and report"
        lede="See what we measure, what remains uncertain and what we do not promise." />
      <Section>
        <div className="grid gap-8 md:grid-cols-2">
          <div className="rounded-[2rem] bg-emerald p-9 text-ivory"><h2 className="font-display text-3xl">We will</h2><ul className="mt-6 space-y-4">{will.map((w) => <li key={w} className="flex gap-3"><span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-harvest" />{w}</li>)}</ul></div>
          <div className="rounded-[2rem] border border-border bg-card p-9"><h2 className="font-display text-3xl text-emerald">We will not</h2><ul className="mt-6 space-y-4">{wont.map((w) => <li key={w} className="flex gap-3 text-foreground/80"><span className="mt-2 h-2 w-2 shrink-0 rounded-full border border-destructive" />{w}</li>)}</ul></div>
        </div>
        <div className="mt-10"><AvailabilityNote>Adoption terms, pricing and entitlement are shown per tree once approved. A tree without configured terms says so on its page.</AvailabilityNote></div>
      </Section>
    </>
  );
}

export function LearnPage() {
  useSeo('Learn agriculture', 'Plain-language notes on mango, guava and coconut cultivation in Tamil Nadu.');
  const { data: articles, isLoading, isError, error, refetch } = useListArticles();
  return (
    <>
      <PageHero eyebrow="Learn" title="Tree growing guides" lede="Plain-language notes on growing seasons, tree care and harvest." />
      <Section>
        {isError ? <ErrorState message={errorMessage(error)} onRetry={() => refetch()} /> : isLoading ? (
          <div className="grid gap-8 md:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-72 rounded-[1.5rem]" />)}</div>
        ) : articles && articles.length > 0 ? (
          <div className="grid gap-x-8 gap-y-14 md:grid-cols-3">
            {articles.map((a, i) => (
              <Reveal key={a.id} delay={(i % 3) * 0.06} className={i === 0 ? 'md:col-span-2' : ''}>
                <Link href={`/learn/${a.id}`} className="group block" data-testid={`card-article-${a.id}`}>
                  <div className="aspect-[16/10] overflow-hidden rounded-[1.5rem] bg-secondary">
                    {a.image ? <img src={a.image} alt="" className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-105" /> : <div className="flex h-full items-center justify-center"><BookOpen className="h-12 w-12 text-leaf/50" strokeWidth={1} /></div>}
                  </div>
                  <p className="mt-5 eyebrow text-harvest">{a.category}{a.readingMinutes ? ` · ${a.readingMinutes} min` : ''}</p>
                  <h3 className="mt-2 font-display text-3xl leading-tight text-emerald group-hover:underline group-hover:decoration-harvest group-hover:underline-offset-4">{a.title}</h3>
                  <p className="mt-2 text-muted-foreground">{a.excerpt}</p>
                </Link>
              </Reveal>
            ))}
          </div>
        ) : (
          <EmptyState icon={<BookOpen className="h-6 w-6" />} title="Explore the growing season." body="For a question about a tree or its care, speak with our team." />
        )}
      </Section>
    </>
  );
}

export function ArticlePage() {
  const { id } = useParams<{ id: string }>();
  const { data: articles, isLoading, isError, error, refetch } = useListArticles();
  const article = articles?.find((a) => a.id === id);
  useSeo(article?.title ?? 'Article', article?.excerpt ?? 'A Pick My Tree field note.');
  return (
    <Section className="max-w-3xl">
      <Link href="/learn" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-emerald" data-testid="link-back-learn"><ArrowLeft className="h-4 w-4" /> All field notes</Link>
      {isError ? <div className="mt-8"><ErrorState message={errorMessage(error)} onRetry={() => refetch()} /></div> : isLoading ? (
        <div className="mt-10 space-y-4"><Skeleton className="h-14 w-full" /><Skeleton className="h-64 w-full" /></div>
      ) : !article ? (
        <EmptyState className="mt-10" icon={<BookOpen className="h-6 w-6" />} title="Article not found." body="It may have been unpublished for revision." />
      ) : (
        <article className="mt-10">
          <p className="eyebrow text-harvest">{article.category}{article.readingMinutes ? ` · ${article.readingMinutes} min read` : ''}</p>
          <h1 className="mt-4 text-5xl font-light leading-tight text-emerald" data-testid="text-article-title">{article.title}</h1>
          <p className="mt-5 text-xl leading-relaxed text-muted-foreground">{article.excerpt}</p>
          {article.image && <img src={article.image} alt="" className="mt-10 w-full rounded-[1.5rem]" />}
          <div className="prose prose-lg mt-10 max-w-none whitespace-pre-line prose-p:text-foreground/85" data-testid="text-article-body">{article.body}</div>
        </article>
      )}
    </Section>
  );
}

export function NourishPage() {
  useSeo('Nourish — optional extra care', 'Optional, expert-approved additional nutrition for your adopted tree. Never a condition of core care.');
  return (
    <>
      <PageHero eyebrow="Optional care" title="Additional tree care"
        lede="Optional, itemised recommendations from a qualified agronomist. Core care is included; you can decline any extra." image={IMAGES.guava} imageAlt="Guava species imagery" />
      <Section>
        <div className="grid gap-12 lg:grid-cols-2">
          <Steps items={[
            { t: 'Assessment', d: 'A field observation or inspection notes a specific need.' },
            { t: 'Expert recommendation', d: 'Purpose, product, dose, timing, safety restrictions and itemised cost — approved by a qualified agronomist.' },
            { t: 'Your decision', d: 'Approve and pay, or decline. Declining never reduces core care or affects your harvest share.' },
            { t: 'Verified application', d: 'Batch checks, application evidence and manager verification before you are notified.' },
          ]} />
          <div className="space-y-5">
            {['No auto-renewal and no hidden harvest deductions.', 'Recommended, purchased and applied quantities are shown separately.', 'Expired or recalled product batches are blocked from use.', 'Recommendations are never autonomous prescriptions.'].map((t) => (
              <div key={t} className="flex gap-4 rounded-2xl border border-border bg-card p-5"><Sprout className="h-5 w-5 shrink-0 text-leaf" /><p>{t}</p></div>
            ))}
            <AvailabilityNote>Talk to our team about optional care recommendations. Additional care is never charged without your explicit consent.</AvailabilityNote>
          </div>
        </div>
      </Section>
    </>
  );
}

export function GiftPage() {
  useSeo('Gift a tree', 'Gift a tree adoption for weddings, birthdays and remembrance. Gift enquiries are open.');
  return (
    <>
      <PageHero eyebrow="Personal and wedding gifts" title="Give a tree adoption"
        lede="Tell us the occasion. Our team will confirm availability and gift options before taking an order." image={IMAGES.harvestHands} imageAlt="Harvest basket imagery" />
      <Section>
        <div className="grid gap-12 lg:grid-cols-12">
          <div className="lg:col-span-4">
            <Heart className="h-8 w-8 text-harvest" strokeWidth={1.5} />
            <h2 className="mt-4 text-4xl font-light text-emerald">How gifting will work</h2>
            <ul className="mt-6 space-y-4 text-muted-foreground">
              <li>Personal certificate and recipient page in English or Tamil.</li>
              <li>Recipient privacy protected — givers see only what is shared.</li>
              <li>Wedding favours with proof approval before dispatch.</li>
            </ul>
          </div>
          <div className="lg:col-span-8"><EnquiryForm kinds={['personal', 'wedding']} defaultKind="personal" showGiftFields submitLabel="Send gift enquiry" /></div>
        </div>
      </Section>
    </>
  );
}

export function CorporatePage() {
  useSeo('Corporate gifting', 'Bulk tree-adoption gifting for teams and clients, quoted individually.');
  return (
    <>
      <PageHero eyebrow="Corporate gifts" title="Tree gifts for teams"
        lede="Bulk adoptions with recipient pages, co-branded certificates and itemised quotes.">
        <Link href="/gift" className="inline-flex items-center gap-2 rounded-full bg-emerald px-6 py-3 text-sm font-semibold text-ivory" data-testid="link-bulk-gift-order">Order up to 500 harvest gifts online</Link>
      </PageHero>
      <Section>
        <div className="grid gap-12 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-4">
            {[['Quote', 'Tiered by quantity and inventory.'], ['Proof', 'Artwork and certificate approval with change deadlines.'], ['Recipients', 'Bulk upload, scheduled dispatch and redemption.'], ['Reporting', 'Recipient engagement, never their private data.']].map(([t, d]) => (
              <div key={t} className="flex gap-4 rounded-2xl bg-card p-5"><Building2 className="h-5 w-5 shrink-0 text-leaf" /><div><p className="font-semibold text-emerald">{t}</p><p className="text-sm text-muted-foreground">{d}</p></div></div>
            ))}
          </div>
          <div className="lg:col-span-8"><EnquiryForm kinds={['corporate']} defaultKind="corporate" showGiftFields submitLabel="Request a corporate quote" /></div>
        </div>
      </Section>
    </>
  );
}

const FAQS = [
  {
    questionEn: 'How do harvest schemes work?',
    answerEn: 'A scheme may provide a fixed harvest quantity or the full actual yield of a tree. Delivery, farm collection or sale proceeds depend on the selected scheme. Review its costs, terms and risks before paying. Adoption does not transfer land or tree ownership.',
    questionTa: 'அறுவடைத் திட்டங்கள் எப்படிச் செயல்படுகின்றன?',
    answerTa: 'ஒரு திட்டம் குறிப்பிட்ட அறுவடை அளவையோ அல்லது அந்த மரத்தின் உண்மையான முழு மகசூலையோ வழங்கலாம். வீட்டிற்கு வழங்குதல், பண்ணையில் பெற்றுக்கொள்ளுதல் அல்லது அறுவடையை விற்றுத் தொகை பெறுதல் ஆகியவை தேர்ந்தெடுத்த திட்டத்தின் விதிகளின்படி இருக்கும். கட்டணம் செலுத்தும் முன் செலவுகள், விதிகள், அபாயங்களைப் படியுங்கள். தத்தெடுப்பதால் நிலம் அல்லது மரத்தின் உரிமை மாறாது.',
  },
  {
    questionEn: 'How do I adopt a tree?',
    answerEn: 'Browse the catalogue, open a tree profile and compare its harvest schemes. Use online checkout where available, or contact our team about that tree’s availability and options.',
    questionTa: 'ஒரு மரத்தை எப்படித் தத்தெடுப்பது?',
    answerTa: 'பட்டியலில் உள்ள மரங்களைப் பார்த்து, ஒரு மரத்தின் விவரப் பக்கத்தைத் திறந்து அதன் அறுவடைத் திட்டங்களை ஒப்பிடுங்கள். இணையவழி கட்டணம் கிடைத்தால் அங்கே தொடரலாம்; இல்லையெனில் அந்த மரத்தின் கிடைப்பும் விருப்பங்களும் பற்றி எங்கள் குழுவிடம் கேளுங்கள்.',
  },
  {
    questionEn: 'What if my tree has a poor season?',
    answerEn: 'Each scheme explains how losses, shortfalls and remedies are handled before you pay. We record measured quantities and do not promise a yield.',
    questionTa: 'ஒரு பருவத்தில் மகசூல் குறைந்தால் என்ன ஆகும்?',
    answerTa: 'கட்டணம் செலுத்தும் முன் ஒவ்வொரு திட்டமும் இழப்பு, குறைவான அறுவடை மற்றும் அதற்கான தீர்வுகளை விளக்க வேண்டும். உண்மையில் அளந்த அளவையே பதிவு செய்கிறோம்; மகசூல் உறுதி அளிப்பதில்லை.',
  },
  {
    questionEn: 'Where are the farms?',
    answerEn: 'Explore our orchard profiles in the Madurai–Dindigul region of Tamil Nadu. Each listed tree identifies its farm and growing region.',
    questionTa: 'பண்ணைகள் எங்கு உள்ளன?',
    answerTa: 'தமிழ்நாட்டின் மதுரை–திண்டுக்கல் பகுதிகளில் உள்ள பண்ணை விவரங்களைப் பாருங்கள். பட்டியலிடப்பட்ட ஒவ்வொரு மரத்திற்கும் அதன் பண்ணை மற்றும் வளர்ப்பு பகுதி குறிப்பிடப்படும்.',
  },
  {
    questionEn: 'Do the images show my individual tree?',
    answerEn: 'Images labelled Species image or Orchard image show a species or setting, not evidence of an individual tree. Verified tree photos belong on the tree profile and in its private Passport.',
    questionTa: 'படங்களில் இருப்பது நான் தத்தெடுக்கும் அதே மரமா?',
    answerTa: '“Species image” அல்லது “Orchard image” என்று குறிக்கப்பட்ட படங்கள் இனத்தையோ பண்ணைச் சூழலையோ காட்டும்; குறிப்பிட்ட தனி மரத்திற்கான ஆதாரம் அல்ல. சரிபார்க்கப்பட்ட தனி மரப் படங்கள் அதன் விவரப் பக்கத்திலும் தனிப்பட்ட Tree Passport-லும்தான் காட்டப்படும்.',
  },
  {
    questionEn: 'Is a Nourish purchase required?',
    answerEn: 'No. Tree adoption checkout does not require a separate Nourish purchase. Any separately offered care service must show its own terms before you choose it.',
    questionTa: 'Nourish சேவையை வாங்குவது கட்டாயமா?',
    answerTa: 'இல்லை. மரத் தத்தெடுப்புக் கட்டணத்துடன் Nourish சேவையை வாங்க வேண்டியதில்லை. தனியாக வழங்கப்படும் பராமரிப்பு சேவை இருந்தால், அதைத் தேர்வு செய்வதற்கு முன் அதன் விதிகள் காட்டப்படும்.',
  },
  {
    questionEn: 'Can I visit my tree?',
    answerEn: 'Contact our team about farm access and visit options. Please arrange access before travelling to a farm.',
    questionTa: 'என் மரம் உள்ள பண்ணைக்குச் செல்லலாமா?',
    answerTa: 'பண்ணை அணுகல் மற்றும் பார்வையிடும் விருப்பங்கள் பற்றி எங்கள் குழுவிடம் கேளுங்கள். பண்ணைக்குப் பயணம் செய்வதற்கு முன் அனுமதியை ஏற்பாடு செய்யுங்கள்.',
  },
];

export function FaqPage() {
  const { locale } = useSiteLanguage();
  const faqs = useListPublicFaqs();
  const published = faqs.data ?? [];
  const entries = [
    ...FAQS.map(base => published.find(item => item.questionEn === base.questionEn) ?? base),
    ...published.filter(item => !FAQS.some(base => base.questionEn === item.questionEn)),
  ];
  useSeo('Questions', 'Plain answers about adopting a tree with Pick My Tree.');
  return (
    <>
      <PageHero eyebrow="Questions" title="Common questions" lede="Answers about tree adoption, schemes, harvest and payments." />
      <Section className="max-w-4xl">
        {faqs.isError && <ErrorState message={errorMessage(faqs.error)} onRetry={() => void faqs.refetch()} />}
        <Accordion type="single" collapsible className="space-y-3">
          {entries.map((faq, i) => {
            const question = locale === 'ta' ? faq.questionTa : faq.questionEn;
            const answer = locale === 'ta' ? faq.answerTa : faq.answerEn;
            return <AccordionItem key={faq.questionEn} value={`q${i}`} className="rounded-2xl border border-border bg-card px-6">
              <AccordionTrigger className="py-5 text-left font-display text-xl text-emerald hover:no-underline" data-testid={`button-faq-${i}`}>{question}</AccordionTrigger>
              <AccordionContent className="pb-6 text-base leading-relaxed text-muted-foreground">{answer}</AccordionContent>
            </AccordionItem>
          })}
        </Accordion>
        <Link href="/contact" className="mt-10 inline-flex items-center gap-2 font-semibold text-harvest" data-testid="link-faq-contact">{translatePublicCopy('Ask a question', locale)} <ArrowRight className="h-4 w-4" /></Link>
      </Section>
    </>
  );
}

export function ContactPage() {
  useSeo('Contact', 'Contact Pick My Tree about adoption, gifting, farm visits or partnerships.');
  return (
    <>
      <PageHero eyebrow="Contact" title="Contact our team" lede="Ask about trees, adoption, gifts or farm visits. We reply in English or Tamil." />
      <Section>
        <div className="grid gap-12 lg:grid-cols-12">
          <div className="space-y-6 lg:col-span-4">
            <div className="flex gap-4"><MapPin className="h-5 w-5 text-leaf" /><div><p className="font-semibold">Region</p><p className="text-muted-foreground">Madurai–Dindigul, Tamil Nadu</p></div></div>
            <div className="flex gap-4"><Mail className="h-5 w-5 text-leaf" /><div><p className="font-semibold">Replies</p><p className="text-muted-foreground">Send an enquiry below, or use Support in your account to follow a conversation.</p></div></div>
            <div className="flex gap-4"><Clock className="h-5 w-5 text-leaf" /><div><p className="font-semibold">Payments</p><p className="text-muted-foreground">Review your order in checkout before paying through Razorpay. Never share your OTP, card PIN or banking password.</p></div></div>
          </div>
          <div className="lg:col-span-8"><EnquiryForm kinds={['contact', 'adoption', 'visit']} defaultKind="contact" /></div>
        </div>
      </Section>
    </>
  );
}

export function LegalPage({ kind }: { kind: 'privacy' | 'terms' }) {
  const isPrivacy = kind === 'privacy';
  useSeo(isPrivacy ? 'Privacy notice' : 'Terms', isPrivacy ? 'How Pick My Tree uses account and enquiry information, and how to contact us about your data.' : 'Using Pick My Tree and reviewing the terms of your selected harvest scheme.');
  return (
    <>
      <PageHero eyebrow={isPrivacy ? 'Your information' : 'Using Pick My Tree'} title={isPrivacy ? 'Privacy notice' : 'Terms of service'} lede={isPrivacy ? 'How we use the information you share, and how to raise a question about your data.' : 'Understand your selected scheme, harvest choices and order before making a payment.'} />
      <Section className="max-w-3xl">
        <div className="space-y-6 text-lg leading-relaxed text-foreground/85">
          {isPrivacy ? (
            <>
              <p>When you submit an enquiry or create an account, we store the details you give us to respond, maintain your profile and operate your account. Authentication is handled by a managed identity provider.</p>
              <p>You can request access, correction or deletion of your data from your portal under Profile. Requests are recorded and handled by our team; some records may need to be retained where law requires.</p>
            </>
          ) : (
            <>
              <p>Browsing the catalogue or sending an enquiry does not create an adoption or an obligation to pay. A reservation has a displayed expiry; an adoption is confirmed only after payment has been verified for the selected order.</p>
              <p>Your selected scheme’s agreement defines harvest benefits, duration, fulfilment choices, applicable costs, cancellation terms, shortfall remedies and risks. Read that agreement before accepting. Adoption does not transfer ownership of land or trees, and actual yields vary with the season.</p>
              <p>For questions about an order, cancellation or your personal information, <Link href="/contact" className="font-semibold text-emerald underline underline-offset-4">contact our team</Link> or open a case in your customer portal. A support request does not itself execute a refund.</p>
            </>
          )}
        </div>
      </Section>
    </>
  );
}

export function IllustrativeBanner() {
  return <IllustrativeImage src={IMAGES.heroOrchard} alt="Orchard imagery" className="h-40 rounded-2xl" />;
}
