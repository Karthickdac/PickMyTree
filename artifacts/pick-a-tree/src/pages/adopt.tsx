import { useEffect, useState } from 'react';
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
  const [species, setSpecies] = useState(initialSpecies);
  const [text, setText] = useState('');
  const [debounced, setDebounced] = useState('');
  useEffect(() => { setSpecies(initialSpecies); }, [initialSpecies]);
  useEffect(() => { const t = setTimeout(() => setDebounced(text.trim()), 300); return () => clearTimeout(t); }, [text]);

  const params = { ...(debounced ? { search: debounced } : {}), ...(species ? { species } : {}) };
  const { data: trees, isLoading, isError, error, refetch } = useListPublicTrees(params);
  const filtered = !!(debounced || species);

  return (
    <>
      <section className="border-b border-border/60 bg-background">
        <div className="mx-auto max-w-7xl px-5 pb-5 pt-5 md:px-8 md:pb-6 md:pt-7">
          <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Link href="/" className="transition-colors hover:text-emerald" data-testid="link-catalogue-home">Home</Link>
            <ChevronRight className="h-3.5 w-3.5" aria-hidden />
            <span aria-current="page" className="font-medium text-emerald">Catalogue</span>
          </nav>
          <div className="mt-4">
            <h1 className="font-display text-2xl font-medium leading-tight text-emerald sm:text-3xl" data-testid="text-page-title">Choose your tree</h1>
            <p className="mt-1.5 text-sm text-muted-foreground">Browse by fruit, variety or farm.</p>
          </div>
        </div>
      </section>
      <Section className="pt-4 md:pt-6">
        <div className="sticky top-[72px] z-20 -mx-5 mb-10 flex flex-col gap-3 bg-background/90 px-5 py-4 backdrop-blur-md md:mx-0 md:flex-row md:items-center md:rounded-full md:border md:border-border md:px-3 md:py-2">
          <div className="relative flex-1">
            <Search className="absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="Search by tree code, variety or farm" className="h-12 rounded-full border-0 bg-card pl-11 shadow-none md:bg-transparent" data-testid="input-search-trees" />
          </div>
          <div className="flex flex-wrap gap-2 md:flex-nowrap md:overflow-x-auto">
            {['', ...SPECIES.map((s) => s.key)].map((s) => (
              <button key={s || 'all'} type="button" onClick={() => setSpecies(s)} data-testid={`button-filter-${s || 'all'}`}
                className={cn('shrink-0 rounded-full px-5 py-2.5 text-sm font-medium transition-colors', species === s ? 'bg-emerald text-ivory' : 'bg-card text-foreground/75 hover:bg-secondary')}>
                {s || 'All species'}
              </button>
            ))}
          </div>
        </div>

        {isError ? <ErrorState message={errorMessage(error)} onRetry={() => refetch()} /> : isLoading ? (
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map((i) => <div key={i} className="space-y-3"><Skeleton className="aspect-[4/3] rounded-[1.5rem]" /><Skeleton className="h-6 w-2/3" /><Skeleton className="h-4 w-1/2" /></div>)}
          </div>
        ) : trees && trees.length > 0 ? (
          <div className="grid gap-x-6 gap-y-12 sm:grid-cols-2 lg:grid-cols-3">
            {trees.map((t, i) => (
              <Reveal key={t.id} delay={(i % 3) * 0.06}>
                <Link href={`/adopt/${t.id}`} className="group block" data-testid={`card-tree-${t.id}`}>
                  <div className="relative aspect-[4/3] overflow-hidden rounded-[1.5rem] bg-secondary">
                    {(t.images?.[0]?.url ?? t.image) ? <CatalogueTreeImage
                      src={t.images?.[0]?.url ?? t.image ?? ''}
                      fallback={SPECIES.find((item) => item.key.toLowerCase() === t.species.toLowerCase())?.image}
                      alt={t.images?.[0]?.name ?? t.name}
                    /> : (
                      <div className="flex h-full items-center justify-center"><TreeDeciduous className="h-16 w-16 text-leaf/50" strokeWidth={1} /></div>
                    )}
                    <div className="absolute left-3 top-3 flex flex-wrap gap-2"><StatusPill status={t.status} className="bg-card/90" /></div>
                    {t.images?.[0]?.isIllustrative && <span className="absolute bottom-3 left-3 rounded-full bg-card/85 px-2 py-0.5 text-[10px] text-soil">Species image</span>}
                  </div>
                  <div className="mt-4 flex items-start justify-between gap-3">
                    <div>
                      <p className="font-mono text-xs text-harvest">{t.treeCode}</p>
                      <h3 className="mt-1 font-display text-2xl text-emerald">{t.name}</h3>
                      <p className="text-sm text-muted-foreground">{t.species} · {t.variety}</p>
                      <p className="mt-1 flex items-center gap-1 text-sm text-muted-foreground"><MapPin className="h-3.5 w-3.5" />{t.farmName} · {t.zone}</p>
                    </div>
                    <ArrowRight className="mt-6 h-5 w-5 text-emerald transition-transform group-hover:translate-x-1" />
                  </div>
                </Link>
              </Reveal>
            ))}
          </div>
        ) : (
          <EmptyState icon={<Sprout className="h-6 w-6" />}
            title={filtered ? 'No trees match your search.' : 'Find a tree with our team.'}
            body={filtered
              ? 'Try another variety, species or tree code, or clear your filters.'
              : 'Tell us your preferred fruit and growing region, and we will help you explore the options.'}>
            {filtered && <button type="button" onClick={() => { setSpecies(''); setText(''); }} className="rounded-full border border-emerald px-5 py-2.5 text-sm font-semibold text-emerald" data-testid="button-clear-filters">Clear filters</button>}
            <Link href="/contact" className="rounded-full bg-harvest px-5 py-2.5 text-sm font-semibold text-ivory" data-testid="link-empty-enquire">Register adoption interest</Link>
          </EmptyState>
        )}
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
