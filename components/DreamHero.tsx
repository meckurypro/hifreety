'use client';
// Landing page picture. A goal is drawn faintly, then fills in piece by piece as example weeks are saved.
// It plays each goal once and rests; the buttons replay one. Figures come from a published plan, never from here.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { naira } from '@/components/foodie/foodie-utils';

type Example = { name: string; weekly_amount_kobo: number; duration_weeks: number };
type Goal = { key: string; label: string; bg: string; ground: string; parts: ReactNode[] };

const tin = (x: number, y: number, c: string) => <g key={`${x}-${y}`}><rect x={x} y={y} width="26" height="34" rx="4" fill={c} /><rect x={x} y={y + 11} width="26" height="12" fill="#fff" opacity=".75" /></g>;
const bottle = (x: number, y: number, c: string) => <g key={`${x}-${y}`}><path d={`M${x + 7} ${y}h8v9l5 8v23a4 4 0 0 1-4 4H${x + 6}a4 4 0 0 1-4-4V${y + 17}l5-8z`} fill={c} /><rect x={x + 6} y={y - 4} width="10" height="6" rx="2" fill="#234536" /></g>;
const sack = (x: number, y: number, w: number, h: number, band: string) => <g><path d={`M${x + 8} ${y}q${w / 2 - 8} 10 ${w - 16} 0l6 14q8 ${h / 2} 0 ${h - 14}q-${w / 2 - 2} 8-${w - 4} 0q-8-${h / 2} 0-${h - 14}z`} fill="#fffaf0" /><path d={`M${x + 12} ${y + 8}h${w - 24}`} stroke="#c8a565" strokeWidth="4" strokeLinecap="round" /><rect x={x + 1} y={y + h * .42} width={w - 2} height={h * .3} fill={band} /></g>;
const gift = (x: number, y: number, s: number, c: string, r: string) => <g><rect x={x} y={y} width={s} height={s} rx="6" fill={c} /><rect x={x + s / 2 - 6} y={y} width="12" height={s} fill={r} /><rect x={x - 5} y={y - 4} width={s + 10} height="16" rx="5" fill={c} /><rect x={x + s / 2 - 6} y={y - 4} width="12" height="16" fill={r} /><path d={`M${x + s / 2} ${y - 4}c-26-4-24-26-10-24 8 1 10 14 10 24 0-10 2-23 10-24 14-2 16 20-10 24z`} fill="none" stroke={r} strokeWidth="6" strokeLinejoin="round" /></g>;

const GOALS: Goal[] = [
  { key: 'shop', label: 'Shop stock', bg: '#f7e6c4', ground: '#e9cf9b', parts: [
    <g key="wall"><rect x="112" y="112" width="336" height="238" rx="6" fill="#3a6f56" /><rect x="130" y="150" width="300" height="200" fill="#234536" /></g>,
    <g key="awn">{Array.from({ length: 8 }, (_, i) => <path key={i} d={`M${108 + i * 43} 84h43v52a21.5 18 0 0 1-43 0z`} fill={i % 2 ? '#fffaf0' : '#c0694a'} />)}<rect x="104" y="74" width="352" height="16" rx="6" fill="#8d4933" /></g>,
    <g key="shelf"><rect x="142" y="212" width="276" height="8" rx="3" fill="#dcb975" /><rect x="142" y="272" width="276" height="8" rx="3" fill="#dcb975" /></g>,
    <g key="r1">{[150, 184, 218].map((x, i) => tin(x, 178, ['#c0694a', '#dcb975', '#5f93a8'][i]))}</g>,
    <g key="r2">{[262, 292, 322, 352, 382].map((x, i) => bottle(x, 172, ['#e0a63c', '#7da68b', '#e0a63c', '#b98aa0', '#7da68b'][i]))}</g>,
    <g key="r3">{[150, 184, 218, 252, 286, 320, 354, 386].map((x, i) => tin(x, 238, ['#7da68b', '#7da68b', '#dcb975', '#dcb975', '#c0694a', '#c0694a', '#5f93a8', '#5f93a8'][i]))}</g>,
    <g key="cnt"><rect x="96" y="312" width="368" height="18" rx="6" fill="#a8674a" /><rect x="110" y="328" width="340" height="40" fill="#8d4933" /></g>,
    <g key="sacks">{sack(52, 268, 78, 100, '#3a6f56')}{sack(430, 256, 84, 112, '#c0694a')}</g>,
  ] },
  { key: 'school', label: 'School fees', bg: '#cfe3ea', ground: '#a9cbd6', parts: [
    <g key="body"><path d="M190 200q0-92 90-92t90 92v150q0 18-18 18H208q-18 0-18-18z" fill="#c0694a" /><path d="M190 214h180" stroke="#8d4933" strokeWidth="5" strokeDasharray="10 7" /></g>,
    <g key="handle"><path d="M252 112q0-42 28-42t28 42" fill="none" stroke="#8d4933" strokeWidth="12" strokeLinecap="round" /><path d="M190 236q-28 8-26 50v48q0 12 12 12h14M370 236q28 8 26 50v48q0 12-12 12h-14" fill="#a8573c" /></g>,
    <g key="pocket"><rect x="214" y="256" width="132" height="94" rx="16" fill="#dd8a68" /><path d="M214 284h132" stroke="#8d4933" strokeWidth="5" /><rect x="272" y="280" width="16" height="24" rx="5" fill="#dcb975" /></g>,
    <g key="b1"><rect x="48" y="340" width="122" height="28" rx="5" fill="#3a6f56" /><rect x="58" y="346" width="106" height="16" fill="#fffaf0" /></g>,
    <g key="b2"><rect x="60" y="312" width="104" height="28" rx="5" fill="#dcb975" /><rect x="70" y="318" width="88" height="16" fill="#fffaf0" /></g>,
    <g key="b3"><rect x="52" y="284" width="112" height="28" rx="5" fill="#64404f" /><rect x="62" y="290" width="96" height="16" fill="#fffaf0" /></g>,
    <g key="pens"><path d="M432 250l10-28 10 28v62h-20z" fill="#dcb975" /><path d="M438 233l4-11 4 11z" fill="#234536" /><path d="M462 236l10-28 10 28v76h-20z" fill="#3a6f56" /><path d="M468 219l4-11 4 11z" fill="#234536" /><path d="M418 296h78l-7 66q-1 6-7 6h-50q-6 0-7-6z" fill="#2f6178" /></g>,
    <g key="cap"><path d="M232 58v42q48 22 96 0V58z" fill="#3a6f56" /><path d="M280 24l92 32-92 32-92-32z" fill="#234536" /><path d="M362 60v34" stroke="#dcb975" strokeWidth="5" strokeLinecap="round" /><circle cx="362" cy="100" r="8" fill="#dcb975" /></g>,
  ] },
  { key: 'december', label: 'December', bg: '#ecd3cf', ground: '#d9b1a9', parts: [
    <g key="lights"><path d="M20 34q130 74 260 14t260-14" fill="none" stroke="#64404f" strokeWidth="4" />{[[70, 57], [130, 73], [190, 73], [250, 60], [316, 33], [380, 18], [444, 15], [504, 23]].map(([x, y], i) => <circle key={x} cx={x} cy={y + 9} r="10" fill={['#dcb975', '#c0694a', '#3a6f56', '#fffaf0'][i % 4]} />)}</g>,
    <g key="table"><rect x="40" y="318" width="480" height="20" rx="8" fill="#8d4933" /><path d="M62 338h436l-14 30H76z" fill="#fffaf0" /></g>,
    <g key="sack">{sack(64, 168, 112, 152, '#3a6f56')}</g>,
    <g key="oil"><path d="M196 222h26v18l12 16v54q0 8-8 8h-34q-8 0-8-8v-54l12-16z" fill="#e0a63c" /><rect x="194" y="208" width="30" height="16" rx="4" fill="#c0694a" /><rect x="184" y="268" width="50" height="28" fill="#fffaf0" /></g>,
    <g key="pot"><path d="M252 250h134v44q0 24-24 24h-86q-24 0-24-24z" fill="#234536" /><path d="M252 268h-16M386 268h16" stroke="#234536" strokeWidth="12" strokeLinecap="round" /></g>,
    <g key="rice"><path d="M256 252q8-44 63-44t63 44z" fill="#d9713f" />{[[286, 236], [306, 222], [330, 230], [350, 240], [318, 242]].map(([x, y], i) => <circle key={x} cx={x} cy={y} r="5" fill={i % 2 ? '#3a6f56' : '#f3cf7f'} />)}</g>,
    <g key="g1">{gift(424, 246, 72, '#3a6f56', '#dcb975')}</g>,
    <g key="g2">{gift(436, 180, 46, '#c0694a', '#fffaf0')}</g>,
  ] },
];

export default function DreamHero({ plan }: { plan: Example | null }) {
  const weeks = plan?.duration_weeks ?? 25;
  const [g, setG] = useState(0); const [week, setWeek] = useState(0); const [run, setRun] = useState(0); // run: replays the chosen goal
  const auto = useRef(true); const box = useRef<HTMLElement>(null); const [seen, setSeen] = useState(false); const [still, setStill] = useState(false);

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { setStill(true); setWeek(weeks); return; }
    const io = new IntersectionObserver(e => setSeen(e[0].isIntersecting), { threshold: .3 });
    if (box.current) io.observe(box.current);
    return () => io.disconnect();
  }, [weeks]);
  useEffect(() => {
    if (!seen || still) return;
    if (week < weeks) { const t = setTimeout(() => setWeek(week + 1), week ? 3600 / weeks : 500); return () => clearTimeout(t); }
    if (!auto.current || g === GOALS.length - 1) return;
    const t = setTimeout(() => { setG(g + 1); setWeek(0); }, 1900); return () => clearTimeout(t);
  }, [seen, still, week, weeks, g, run]);

  const pick = (i: number) => { auto.current = false; setG(i); setWeek(still ? weeks : 0); setRun(run + 1); };
  const goal = GOALS[g];
  return <figure className="dh" ref={box}>
    <div className="dh-scene" style={{ background: goal.ground }}>
      <svg viewBox="0 0 560 400" role="img" aria-label={`A drawing of ${goal.label.toLowerCase()} that fills in as each week is saved`}>
        <rect y="-60" width="560" height="422" fill={goal.bg} />
        <g key={goal.key}>{goal.parts.map((p, i) => <g key={i} className={`dh-part${week >= Math.ceil((i + 1) * weeks / goal.parts.length) ? ' in' : ''}`}>{p}</g>)}</g>
      </svg>
    </div>
    <figcaption className="dh-card">
      <div className="dh-row" aria-hidden="true"><span>{week >= weeks ? 'Saved' : 'Saving'}<b>{plan ? naira(plan.weekly_amount_kobo * week) : goal.label}</b></span><span className="r">Week<b>{week} of {weeks}</b></span></div>
      <div className="dh-bar" aria-hidden="true"><i style={{ transform: `scaleX(${week / weeks})` }} /></div>
      {plan && <small>Example: {naira(plan.weekly_amount_kobo)} a week on the {plan.name}</small>}
    </figcaption>
    <div className="dh-pick" role="group" aria-label="See another goal">{GOALS.map((x, i) => <button type="button" key={x.key} aria-pressed={i === g} onClick={() => pick(i)}>{x.label}</button>)}</div>
  </figure>;
}
