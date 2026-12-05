'use client';
import { useEffect } from 'react';

// Scroll behaviour for the landing page: reveal-on-scroll and the nav background. Renders nothing.
export default function LandingFx() {
  useEffect(() => {
    const root = document.querySelector('.lp') as HTMLElement | null;
    if (!root) return;
    const nav = root.querySelector('.lp-nav');
    const reveal = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); reveal.unobserve(e.target); } }), { threshold: 0.12, rootMargin: '0px 0px -6% 0px' });
    root.querySelectorAll('[data-r]').forEach(el => reveal.observe(el));
    const steps = new IntersectionObserver(es => es.forEach(e => e.target.classList.toggle('on', e.isIntersecting)), { rootMargin: '-38% 0px -38% 0px' });
    root.querySelectorAll('.lp-step').forEach(el => steps.observe(el));
    const onScroll = () => nav?.classList.toggle('solid', window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { reveal.disconnect(); steps.disconnect(); window.removeEventListener('scroll', onScroll); };
  }, []);
  return null;
}
