'use client';
import { useEffect } from 'react';

// Scroll behaviour for the landing page: reveal-on-scroll, nav background, the "how it works" focus
// and the statement that lights up word by word. Renders nothing. Respects reduced motion.
export default function LandingFx() {
  useEffect(() => {
    const root = document.querySelector('.lp') as HTMLElement | null;
    if (!root) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const nav = root.querySelector('.lp-nav');
    const stat = root.querySelector('.lp-words');
    const words = Array.from(root.querySelectorAll('.lp-words .w'));

    const reveal = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); reveal.unobserve(e.target); } }), { threshold: 0.12, rootMargin: '0px 0px -6% 0px' });
    root.querySelectorAll('[data-r]').forEach(el => reveal.observe(el));

    const steps = new IntersectionObserver(es => es.forEach(e => e.target.classList.toggle('on', e.isIntersecting)), { rootMargin: '-38% 0px -38% 0px' });
    root.querySelectorAll('.lp-step').forEach(el => steps.observe(el));

    let raf = 0;
    const update = () => {
      raf = 0;
      nav?.classList.toggle('solid', window.scrollY > 24);
      if (!stat || !words.length) return;
      const r = stat.getBoundingClientRect(); const vh = window.innerHeight;
      const p = Math.min(1, Math.max(0, (vh * 0.78 - r.top) / (r.height + vh * 0.22)));
      const n = reduce ? words.length : Math.round(p * words.length * 1.04);
      words.forEach((w, i) => w.classList.toggle('lit', i < n));
    };
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(update); };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => { reveal.disconnect(); steps.disconnect(); window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onScroll); if (raf) cancelAnimationFrame(raf); };
  }, []);
  return null;
}
