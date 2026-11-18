import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';

export function StepRail({ steps, current, onJump }: { steps: string[]; current: number; onJump: (i: number) => void }) {
  return <ol className="flex items-center gap-2" data-testid="rail-steps">
    {steps.map((s, i) => {
      const done = i < current, here = i === current;
      return <li key={s} className="flex flex-1 items-center gap-2 last:flex-none">
        <button type="button" disabled={!done} onClick={() => onJump(i)} aria-label={`Step ${i + 1}: ${s}`} aria-current={here ? 'step' : undefined}
          className={cn('flex flex-col items-center gap-1 rounded-xl py-1 pr-1 text-sm transition-colors sm:flex-row sm:gap-2 sm:rounded-full sm:pr-3', done && 'hover:text-emerald', here ? 'font-semibold text-emerald' : done ? 'text-leaf' : 'text-muted-foreground')} data-testid={`button-step-${i}`}>
          <span className={cn('flex h-7 w-7 shrink-0 items-center justify-center rounded-full border font-mono text-xs transition-colors duration-300',
            here ? 'border-emerald bg-emerald text-ivory' : done ? 'border-leaf bg-leaf/15 text-leaf' : 'border-border bg-card')}>
            {done ? <Check className="h-3.5 w-3.5" /> : i + 1}
          </span>
          <span className="text-[10px] leading-tight sm:text-sm">{s}</span>
        </button>
        {i < steps.length - 1 && <span className="relative h-px flex-1 overflow-hidden bg-border"><span className={cn('absolute inset-0 origin-left bg-leaf transition-transform duration-500 motion-reduce:transition-none', done ? 'scale-x-100' : 'scale-x-0')} /></span>}
      </li>;
    })}
  </ol>;
}
