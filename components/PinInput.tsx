// components/PinInput.tsx
// Four boxes and our own number pad, like a bank app: the phone keyboard never opens, and the digits are never shown.
// A real (hidden) input sits behind the boxes for physical keyboards and screen readers.
'use client';
import { useEffect, useRef } from 'react';
import { Delete } from 'lucide-react';
import { PIN_LENGTH } from '@/lib/security';

export default function PinInput({ value, onChange, onComplete, disabled, label }: {
  value: string; onChange: (v: string) => void; onComplete?: (v: string) => void; disabled?: boolean; label: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const cur = useRef(value); cur.current = value; // two quick taps can land before React re-renders
  useEffect(() => { const t = setTimeout(() => ref.current?.focus({ preventScroll: true }), 50); return () => clearTimeout(t); }, []);
  const put = (raw: string) => {
    if (disabled || (cur.current.length === PIN_LENGTH && raw.length >= PIN_LENGTH)) return;
    const v = raw.replace(/\D/g, '').slice(0, PIN_LENGTH); cur.current = v; onChange(v); if (v.length === PIN_LENGTH) onComplete?.(v);
  };
  const Key = (n: string) => <button key={n} type="button" disabled={disabled} onClick={() => put(cur.current + n)}>{n}</button>;
  return <>
    <div className="pin-wrap" onClick={() => ref.current?.focus()}>
      <div className="pin-dots" aria-hidden="true">{Array.from({ length: PIN_LENGTH }, (_, i) => <span key={i} className={`pin-dot${i < value.length ? ' on' : ''}${i === value.length ? ' cur' : ''}`} />)}</div>
      <input ref={ref} className="pin-real" type="password" inputMode="none" pattern="[0-9]*" autoComplete="off" autoCorrect="off" spellCheck={false}
        maxLength={PIN_LENGTH} value={value} disabled={disabled} aria-label={label} onChange={e => put(e.target.value)} />
    </div>
    <div className="keypad" role="group" aria-label="Number pad">{['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(Key)}<span />{Key('0')}<button type="button" className="del" aria-label="Delete" disabled={disabled || !value} onClick={() => put(cur.current.slice(0, -1))}><Delete size={24} aria-hidden="true" /></button></div>
  </>;
}
