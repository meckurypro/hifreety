// components/ThriftCard.tsx
// The paper card a thrift collector stamps, on screen: one box a week, ten to a row so it is easy to count.
import { Check, X } from 'lucide-react';

export default function ThriftCard({ paid, weeks, missed = false, active = true }: { paid: number; weeks: number; missed?: boolean; active?: boolean }) {
  return <div className="tc" role="img" aria-label={`${paid} of ${weeks} weeks paid${missed ? ', one week missed' : ''}`}>
    {Array.from({ length: weeks }, (_, i) => {
      const cls = i < paid ? 'paid' : i === paid && missed ? 'missed' : i === paid && active ? 'now' : '';
      return <i key={i} className={cls}>{cls === 'paid' ? <Check /> : cls === 'missed' ? <X /> : null}</i>;
    })}
  </div>;
}
