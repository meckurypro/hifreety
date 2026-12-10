'use client';
import { AlertCircle, ChevronRight, Clock, Copy, Network, PiggyBank, Plus, Share2, ShieldCheck, CheckCircle2 } from 'lucide-react';
import { TERMS } from '@/lib/terms';
import { type Chain, type ChainInv, type Standing, STANDING_TEXT, STATUS_TEXT, MAX_CHAIN, overall, weeksToGood } from '@/lib/standing';

export type SlotInfo = { bonus: number; payout: number | null; awarded: boolean | null };

export const StandingBadge = ({ s }: { s: Standing }) => <span className={`stand ${s}`}>{STANDING_TEXT[s]}</span>;

/** One line telling the member whether the cash bonus of this contribution is secured. */
export function BonusLine({ inv, bonus }: { inv: Pick<ChainInv, 'has_good_child' | 'status'>; bonus: boolean }) {
  if (!bonus || inv.status === 'cleared' || inv.status === 'cancelled') return null;
  return inv.has_good_child
    ? <p className="bonus yes"><CheckCircle2 size={18} aria-hidden="true" /><span><b>{TERMS.bonus} secured.</b> A child contribution is in good standing.</span></p>
    : <p className="bonus no"><Clock size={18} aria-hidden="true" /><span><b>{TERMS.bonus} not secured yet.</b> It needs a child contribution in good standing: no default and more than half of its weeks paid.</span></p>;
}

export function StandingBanner({ chain, onOpen }: { chain: Chain | null; onOpen?: () => void }) {
  const o = overall(chain);
  const Icon = o.tone === 'good' ? ShieldCheck : o.tone === 'defaulted' ? AlertCircle : o.tone === 'building' ? Clock : Network;
  const inner = <><Icon size={24} aria-hidden="true" /><div className="grow"><b>{o.title}</b><small>{o.body}</small></div>{onOpen && <ChevronRight size={20} aria-hidden="true" />}</>;
  return onOpen ? <button className={`standbar ${o.tone}`} onClick={onOpen}>{inner}</button> : <div className={`standbar ${o.tone}`} role="status">{inner}</div>;
}

const Pfp = ({ url, name, onClick }: { url?: string; name: string | null; onClick?: () => void }) => {
  const initials = (name || '?').split(/\s+/).map(x => x[0]).slice(0, 2).join('').toUpperCase();
  const inner = url ? <img src={url} alt="" /> : initials;
  return onClick ? <button className="pfp" onClick={onClick} aria-label={`View ${name || 'member'}’s photo`}>{inner}</button> : <span className="pfp" aria-hidden="true">{inner}</span>;
};

const when = (iso: string) => new Date(iso).toLocaleDateString('en-NG', { timeZone: 'Africa/Lagos', day: 'numeric', month: 'short', year: 'numeric' });

export default function ChainView({ chain, avatars, info, naira, onPhoto, onOpenSlot, onNew, say, onRetry }: {
  chain: Chain | null; avatars: Record<string, string>; info: Record<string, SlotInfo>; naira: (kobo: number) => string;
  onPhoto: (url: string, name: string) => void; onOpenSlot: (id: string) => void; onNew: () => void;
  say: (m: string, err?: boolean) => void; onRetry: () => void;
}) {
  if (!chain) return <div className="banner" role="alert"><AlertCircle size={20} />We could not load your chain.<button className="btn light" onClick={onRetry}>Retry</button></div>;
  const code = chain.referral_code;
  const link = typeof window !== 'undefined' ? `${window.location.origin}/login?ref=${code}` : '';
  const copy = (t: string) => navigator.clipboard?.writeText(t).then(() => say('Copied.'), () => say('Could not copy.', true));
  const share = async () => {
    const data = { title: 'Hifreety Empowerment', text: `Join me on Hifreety Empowerment. Use my referral code ${code}.`, url: link };
    if (typeof navigator.share === 'function') { try { await navigator.share(data); } catch { /* cancelled */ } } else copy(link);
  };
  const idx = new Map(chain.investments.map(i => [i.id, i.chain_index]));

  return <>
    <StandingBanner chain={chain} />

    <div className="card refcard">
      <div className="info"><b>Your referral code</b><p>Friends who sign up with it join your chain. Their first contribution is chained under your latest contribution.</p></div>
      <div className="refcode" aria-label={`Referral code ${code}`}>{code}</div>
      <div className="refbtns">
        <button className="btn ghost" onClick={() => copy(code)}><Copy size={18} /> Copy code</button>
        <button className="btn ghost" onClick={() => copy(link)}><Copy size={18} /> Copy link</button>
        <button className="btn ok" onClick={share}><Share2 size={18} /> Share</button>
      </div>
    </div>

    <section>
      <div className="sec"><h2>My chain</h2><small>{chain.investments.length} of {MAX_CHAIN}</small></div>
      {chain.investments.length ? <div className="chain">{chain.investments.map(inv => {
        const si = info[inv.id]; const hasBonus = !!si && si.bonus > 0;
        return <div className={`chain-item st-${inv.status}`} key={inv.id}>
          <div className="cnode">
            <div className="slot-head"><div className="grow"><b>#{inv.chain_index} · {inv.name}</b><small>{inv.weeks_paid} of {inv.duration_weeks} weeks</small></div><span className={`status ${inv.status}`}>{STATUS_TEXT[inv.status]}</span></div>
            <div className="progress"><i style={{ width: `${Math.min(100, inv.weeks_paid / inv.duration_weeks * 100)}%` }} /></div>
            <div className="badges-row"><StandingBadge s={inv.standing} />{inv.standing === 'building' && <small>{weeksToGood(inv.weeks_paid, inv.duration_weeks)} more {weeksToGood(inv.weeks_paid, inv.duration_weeks) === 1 ? 'week' : 'weeks'} to good standing</small>}</div>
            <BonusLine inv={inv} bonus={hasBonus} />
            {inv.status === 'cleared' && si && hasBonus && <p className={`bonus ${si.awarded ? 'yes' : 'no'}`}><span>{si.awarded ? <><b>{TERMS.bonus} paid.</b> Total payout {naira(si.payout ?? 0)}.</> : <><b>Cleared without the {TERMS.bonus.toLowerCase()}.</b> Payout {naira(si.payout ?? 0)} (total thrift only).</>}</span></p>}
            {inv.children.length > 0 ? <div className="kids"><small className="kids-title">Child {inv.children.length > 1 ? 'contributions' : 'contribution'}</small>{inv.children.map(c => {
              const url = c.owner_avatar_path ? avatars[c.owner_avatar_path] : undefined;
              return <div className="kid" key={c.id}>
                {c.is_self ? <span className="pfp self" aria-hidden="true"><PiggyBank size={22} /></span> : <Pfp url={url} name={c.owner_name} onClick={url ? () => onPhoto(url, c.owner_name || 'Member') : undefined} />}
                <div className="grow"><b>{c.is_self ? `You · #${idx.get(c.id) ?? ''} ${c.name}` : (c.owner_name || 'Member')}</b><small>{c.is_self ? 'Your next contribution' : `Referral · ${c.name}`} · {c.weeks_paid}/{c.duration_weeks} weeks</small></div>
                <div className="badges"><span className={`status ${c.status}`}>{STATUS_TEXT[c.status]}</span><StandingBadge s={c.standing} /></div>
              </div>;
            })}</div> : inv.status !== 'cleared' && <p className="hint">No child contribution yet. Share your referral code, or open another contribution: it counts once it passes half of its weeks without a default.</p>}
            <button className="link detail-link" onClick={() => onOpenSlot(inv.id)}>View details <ChevronRight size={16} aria-hidden="true" /></button>
          </div>
        </div>;
      })}</div> : <p className="empty">You have no contributions yet. Your chain starts with your first one.</p>}
      {chain.investments.length < MAX_CHAIN && <button className="btn ok wide" onClick={onNew}><Plus size={20} /> New contribution</button>}
    </section>

    <section>
      <div className="sec"><h2>My referrals</h2><small>{chain.referrals.length}</small></div>
      <div className="card">{chain.referrals.length ? chain.referrals.map(r => {
        const url = r.avatar_path ? avatars[r.avatar_path] : undefined;
        return <div className="row ref" key={r.id}>
          <Pfp url={url} name={r.name} onClick={url ? () => onPhoto(url, r.name || 'Member') : undefined} />
          <div className="grow"><b>{r.name || 'Member'}</b><small>Joined {when(r.joined_at)}</small><small>{r.investment ? `${r.investment.name} · ${r.investment.weeks_paid}/${r.investment.duration_weeks} weeks` : 'No contribution yet'}</small></div>
          <div className="badges">{r.investment ? <><span className={`status ${r.investment.status}`}>{STATUS_TEXT[r.investment.status]}</span><StandingBadge s={r.investment.standing} /></> : <span className="status none">Not started</span>}</div>
        </div>;
      }) : <p className="empty">No referrals yet. Share your code to grow your chain.</p>}</div>
    </section>

    <div className="card">
      <div className="info"><b>How good standing and the bonus work</b></div>
      <div className="info"><b>Good standing</b><p>A contribution is in good standing when it is not in default and more than half of its weeks are paid.</p></div>
      <div className="info"><b>Your chain</b><p>Each contribution you open is chained to your latest one, up to {MAX_CHAIN} in total (the first plus 49 child contributions). Your own chained contributions use the same plan, and so the same amount, as your first one. A friend who joins with your code starts their first contribution under your latest, and can choose any plan.</p></div>
      <div className="info"><b>The {TERMS.bonus.toLowerCase()}</b><p>When you clear a contribution that has reached maturity, the {TERMS.bonus.toLowerCase()} is paid only if at least one of its child contributions is in good standing at that moment. Otherwise you receive your total thrift only.</p></div>
    </div>
  </>;
}
