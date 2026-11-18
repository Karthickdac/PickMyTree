import { useRef } from 'react';
import { motion, useScroll, useTransform } from 'framer-motion';
import { ArrowRight } from 'lucide-react';
import './_group.css';

// Extracted from the actual homepage Hero before changing it. Routing is inert
// in this isolated source reference; the image is an existing main-app asset.
export default function Current() {
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start start', 'end start'] });
  const y = useTransform(scrollYProgress, [0, 1], ['0%', '18%']);
  const fade = useTransform(scrollYProgress, [0, 0.7], [1, 0]);
  const words = ['Your Tree.', 'Your Harvest.', 'Your Nature.'];
  return (
    <div className="current-home-hero min-h-screen">
      <section ref={ref} className="relative min-h-[calc(100dvh-72px)] overflow-hidden bg-emerald">
        <motion.div style={{ y }} className="absolute inset-0">
          <img src="/@fs/home/runner/workspace/attached_assets/generated_images/hero-orchard.jpg" alt="Mango orchard imagery at golden hour" className="animate-slowzoom h-full w-full object-cover" />
          <div className="absolute inset-0 bg-gradient-to-b from-[hsl(160_62%_8%/0.55)] via-[hsl(160_62%_10%/0.25)] to-[hsl(160_62%_9%/0.92)]" />
        </motion.div>
        <motion.div style={{ opacity: fade }} className="relative z-10 mx-auto flex min-h-[calc(100dvh-72px)] max-w-7xl flex-col justify-end px-5 pb-28 pt-16 md:px-8 md:pb-32">
          <motion.p initial={false} animate={{ opacity: 1 }} className="eyebrow mb-6 text-ivory/80">
            Individual tree adoption · Madurai – Dindigul, Tamil Nadu
          </motion.p>
          <h1 className="font-display text-[3rem] font-light leading-[0.95] text-ivory sm:text-7xl md:text-[6.5rem] lg:text-[7.5rem]">
            {words.map((w, i) => <motion.span key={w} className="block" initial={false} animate={{ opacity: 1, y: 0 }}>{i === 1 ? <em className="text-harvest">{w}</em> : w}</motion.span>)}
          </h1>
          <motion.div initial={false} animate={{ opacity: 1, y: 0 }} className="mt-10 grid gap-8 border-t border-ivory/20 pt-8 md:grid-cols-12">
            <p className="text-lg leading-relaxed text-ivory/85 md:col-span-6 md:text-xl">
              Explore coded mango, guava and coconut trees in Tamil Nadu. Discover each farm, its trees and its season, and check each tree's availability.
            </p>
            <div className="flex flex-wrap items-start gap-3 md:col-span-6 md:justify-end">
              <a href="#" onClick={e => e.preventDefault()} className="group inline-flex items-center gap-2 rounded-full bg-harvest px-7 py-4 font-semibold text-ivory transition-transform hover:-translate-y-0.5">
                Browse trees <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
              </a>
              <a href="#" onClick={e => e.preventDefault()} className="inline-flex items-center gap-2 rounded-full bg-ivory px-7 py-4 font-semibold text-emerald">See the farms</a>
            </div>
          </motion.div>
          <p className="mt-8 text-[11px] text-ivory/55">Species &amp; orchard imagery</p>
        </motion.div>
      </section>
    </div>
  );
}
