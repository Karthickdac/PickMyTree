import { useEffect, useMemo, useState } from 'react';
import { Link, useSearch } from 'wouter';
import { ArrowRight, ChevronRight, MapPin, Search, Sprout, TreeDeciduous } from 'lucide-react';
import { useListPublicTrees } from '@workspace/api-client-react';
import { errorMessage, SPECIES, useSeo } from '@/lib/brand';
import { EmptyState, ErrorState, Reveal, Section, StatusPill } from '@/components/site/bits';
import { Skeleton } from '@/components/ui/skeleton';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
export { TreeDetailPage } from '@/components/adoption/tree-plans-page';

export function AdoptPage() {
  useSeo('Adopt a Tree', 'Explore tree profiles, farms and growing seasons in the Madurai–Dindigul region.');
  const search = useSearch();
  const initialSpecies = new URLSearchParams(search).get('species') ?? '';
  const initialVariety = new URLSearchParams(search).get('variety') ?? '';
  const [species, setSpecies] = useState(initialSpecies);
  const [text, setText] = useState('');
  const [debounced, setDebounced] = useState('');
  useEffect(() => { setSpecies(initialSpecies); }, [initialSpecies]);
  useEffect(() => { const t = setTimeout(() => setDebounced(text.trim()), 300); return () => clearTimeout(t); }, [text]);

  const params = { ...(debounced ? { search: debounced } : {}), ...(species ? { species } : {}) };
  const { data: allTrees, isLoading, isError, error, refetch } = useListPublicTrees(params);
  const [variety, setVariety] = useState(initialVariety);
  const [sort, setSort] = useState('featured');
  useEffect(() => { setVariety(initialVariety); }, [initialVariety]);
  const [visible, setVisible] = useState(24);
  useEffect(() => { setVisible(24); }, [debounced, species, variety]);
  const varieties = useMemo(() => {
    const counts = new Map<string, number>();
    for (const t of allTrees ?? []) if (t.variety) counts.set(t.variety, (counts.get(t.variety) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [allTrees]);
  const trees = useMemo(() => {
    const list = (allTrees ?? []).filter((t) => !variety || t.variety === variety);
    if (sort === 'code') return [...list].sort((a, b) => a.treeCode.localeCompare(b.treeCode));
    if (sort === 'variety') return [...list].sort((a, b) => a.variety.localeCompare(b.variety) || a.treeCode.localeCompare(b.treeCode));
    if (sort === 'name') return [...list].sort((a, b) => a.name.localeCompare(b.name));
    return list;
  }, [allTrees, variety, sort]);
  const filtered = !!(debounced || species || variety);

  return (
    <>
      <section className="catalogue-hero relative overflow-hidden border-b border-border/60">
        <div className="relative mx-auto max-w-7xl px-5 pb-7 pt-6 md:px-8 md:pb-9 md:pt-9">
          <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Link href="/" className="transition-colors hover:text-emerald" data-testid="link-catalogue-home">Home</Link>
            <ChevronRight className="h-3.5 w-3.5" aria-hidden />
            <span aria-current="page" className="font-medium text-emerald">Catalogue</span>
          </nav>
          <div className="mt-4">
            <p className="eyebrow text-leaf">Mango · Guava · Coconut</p>
            <h1 className="mt-2 font-display text-4xl font-light leading-tight text-emerald sm:text-5xl" data-testid="text-page-title">Choose your <em className="text-harvest">tree</em></h1>
            <p className="mt-3 max-w-xl text-muted-foreground">Browse by fruit, variety or farm. Every tree has its own page with its farm, season and current harvest plans.</p>
            {trees && <p className="mt-4 inline-flex items-center gap-2 rounded-full bg-card/80 px-3.5 py-1.5 text-xs font-semibold text-emerald shadow-sm"><Sprout className="h-3.5 w-3.5 text-harvest" />{trees.length} {trees.length === 1 ? 'tree' : 'trees'} listed{variety ? ` · ${variety}` : ''}</p>}
          </div>
        </div>
      </section>
      <Section className="pt-4 md:pt-6">
        <div className="sticky top-[calc(76px+var(--sat))] min-[480px]:top-[calc(96px+var(--sat))] z-20 -mx-5 mb-10 flex flex-col gap-3 bg-background/90 px-5 py-4 backdrop-blur-md md:mx-0 md:flex-row md:items-center md:rounded-full md:border md:border-border md:px-3 md:py-2">
          <div className="relative flex-1">
            <Search className="absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="Search by tree code, variety or farm" className="h-12 rounded-full border-0 bg-card pl-11 shadow-none md:bg-transparent" data-testid="input-search-trees" />
          </div>
          <div className="flex flex-nowrap gap-2 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {['', ...SPECIES.map((s) => s.key)].map((s) => (
              <button key={s || 'all'} type="button" onClick={() => setSpecies(s)} data-testid={`button-filter-${s || 'all'}`}
                className={cn('shrink-0 rounded-full px-5 py-2.5 text-sm font-medium transition-colors', species === s ? 'bg-emerald text-ivory' : 'bg-card text-foreground/75 hover:bg-secondary')}>
                {s || 'All species'}
              </button>
            ))}
          </div>
        </div>

        <div className="mb-8 flex flex-wrap items-center gap-2">
          <div className="flex flex-nowrap gap-2 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" aria-label="Filter by variety">
            <button type="button" onClick={() => setVariety('')} data-testid="button-variety-all"
              className={cn('shrink-0 whitespace-nowrap rounded-full px-4 py-2 text-sm font-medium transition-colors', !variety ? 'bg-harvest text-ivory' : 'bg-card text-foreground/75 hover:bg-secondary')}>
              All varieties · {allTrees?.length ?? 0}
            </button>
            {varieties.map(([v, n]) => (
              <button key={v} type="button" onClick={() => setVariety(variety === v ? '' : v)} data-testid={`button-variety-${v.toLowerCase().replace(/\s+/g, '-')}`}
                className={cn('shrink-0 whitespace-nowrap rounded-full px-4 py-2 text-sm font-medium transition-colors', variety === v ? 'bg-harvest text-ivory' : 'bg-card text-foreground/75 hover:bg-secondary')}>
                {v} · {n}
              </button>
            ))}
          </div>
          <label className="ml-auto flex items-center gap-2 text-sm text-muted-foreground">Sort
            <select value={sort} onChange={(e) => setSort(e.target.value)} data-testid="select-sort-trees"
              className="h-10 rounded-full border border-border bg-card px-3.5 text-sm font-medium text-emerald outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <option value="featured">Featured</option>
              <option value="variety">Variety A–Z</option>
              <option value="code">Tree code</option>
              <option value="name">Name A–Z</option>
            </select>
          </label>
        </div>

        {isError ? <ErrorState message={errorMessage(error)} onRetry={() => refetch()} /> : isLoading ? (
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map((i) => <div key={i} className="space-y-3"><Skeleton className="aspect-[4/3] rounded-[1.5rem]" /><Skeleton className="h-6 w-2/3" /><Skeleton className="h-4 w-1/2" /></div>)}
          </div>
        ) : trees && trees.length > 0 ? (
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {trees.slice(0, visible).map((t, i) => (
              <Reveal key={t.id} delay={(i % 3) * 0.06}>
                <Link href={`/adopt/${t.id}`} className="tree-card group block overflow-hidden rounded-[1.75rem] border border-border/70 bg-card shadow-sm transition-all duration-300 hover:-translate-y-1.5 hover:border-leaf/50 hover:shadow-xl" data-testid={`card-tree-${t.id}`}>
                  <div className="relative aspect-[4/3] overflow-hidden bg-secondary">
                    <CatalogueTreeImage
                      src={t.images?.[0]?.url ?? t.image ?? SPECIES.find((item) => item.key.toLowerCase() === t.species.toLowerCase())?.image ?? ''}
                      fallback={SPECIES.find((item) => item.key.toLowerCase() === t.species.toLowerCase())?.image}
                      alt={t.images?.[0]?.name ?? `${t.species} species imagery`}
                    />
                    <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[hsl(160_62%_8%/0.45)] via-transparent to-transparent opacity-80 transition-opacity group-hover:opacity-100" />
                    <div className="absolute left-3 top-3 flex flex-wrap gap-2">
                      <StatusPill status={t.status} className="bg-card/92 shadow-sm backdrop-blur" />
                      {t.variety && <span className="inline-flex items-center rounded-full bg-emerald/85 px-2.5 py-0.5 text-[11px] font-semibold text-ivory shadow-sm backdrop-blur">{t.variety}</span>}
                      {t.isSample && <span className="inline-flex items-center rounded-full bg-harvest px-2.5 py-0.5 font-mono text-[11px] uppercase tracking-wider text-ivory shadow-sm">Sample</span>}
                    </div>
                    {(!t.images?.[0]?.url && !t.image) || t.images?.[0]?.isIllustrative ? <span className="absolute bottom-3 left-3 rounded-full bg-[hsl(160_62%_10%/0.78)] px-2.5 py-1 text-[10px] font-medium text-ivory backdrop-blur">Species image</span> : null}
                    {t.age && <span className="absolute bottom-3 right-3 rounded-full bg-card/92 px-2.5 py-1 text-[11px] font-semibold text-emerald shadow-sm backdrop-blur">{t.age}</span>}
                  </div>
                  <div className="flex items-start justify-between gap-3 p-5">
                    <div className="min-w-0">
                      <p className="font-mono text-xs tracking-wide text-harvest">{t.treeCode}</p>
                      <h3 className="mt-1 font-display text-2xl leading-snug text-emerald">{t.name}</h3>
                      <p className="text-sm text-muted-foreground">{t.species} · {t.variety}</p>
                      <p className="mt-1.5 flex items-center gap-1 truncate text-sm text-muted-foreground"><MapPin className="h-3.5 w-3.5 shrink-0 text-leaf" />{t.farmName} · {t.zone}</p>
                    </div>
                    <span className="mt-1 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-secondary text-emerald transition-all group-hover:bg-emerald group-hover:text-ivory"><ArrowRight className="h-4.5 w-4.5 transition-transform group-hover:translate-x-0.5" /></span>
                  </div>
                </Link>
              </Reveal>
            ))}
          </div>
        ) : null}
        {!isLoading && !isError && trees.length > visible && (
          <div className="mt-10 text-center">
            <button type="button" onClick={() => setVisible((v) => v + 24)} data-testid="button-show-more-trees"
              className="rounded-full bg-emerald px-7 py-3 font-semibold text-ivory transition-opacity hover:opacity-90">
              Show more trees ({trees.length - visible} more)
            </button>
          </div>
        )}
        {!isLoading && !isError && trees.length === 0 ? (
          <EmptyState icon={<Sprout className="h-6 w-6" />}
            title={filtered ? 'No trees match your search.' : 'Find a tree with our team.'}
            body={filtered
              ? 'Try another variety, species or tree code, or clear your filters.'
              : 'Tell us your preferred fruit and growing region, and we will help you explore the options.'}>
            {filtered && <button type="button" onClick={() => { setSpecies(''); setText(''); setVariety(''); }} className="rounded-full border border-emerald px-5 py-2.5 text-sm font-semibold text-emerald" data-testid="button-clear-filters">Clear filters</button>}
            <Link href="/contact" className="rounded-full bg-harvest px-5 py-2.5 text-sm font-semibold text-ivory" data-testid="link-empty-enquire">Register adoption interest</Link>
          </EmptyState>
        ) : null}
      </Section>
    </>
  );
}

function CatalogueTreeImage({ src, fallback, alt }: { src: string; fallback?: string; alt: string }) {
  const [currentSrc, setCurrentSrc] = useState(src);
  const [failed, setFailed] = useState(false);

  if (failed) {
    return <div className="flex h-full w-full items-center justify-center"><TreeDeciduous className="h-16 w-16 text-leaf/50" strokeWidth={1} /></div>;
  }

  return <img
    src={currentSrc}
    alt={alt}
    className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-105"
    onError={() => {
      if (fallback && currentSrc !== fallback) setCurrentSrc(fallback);
      else setFailed(true);
    }}
  />;
}
