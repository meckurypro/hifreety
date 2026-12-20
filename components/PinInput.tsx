// components/PinInput.tsx
// Four boxes, one real numeric input behind them. Opens the number keypad on phones, never shows the digits.
'use client';
import { useEffect, useRef } from 'react';
import { PIN_LENGTH } from '@/lib/security';

export default function PinInput({ value, onChange, onComplete, disabled, label }: {
  value: string; onChange: (v: string) => void; onComplete?: (v: string) => void; disabled?: boolean; label: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { const t = setTimeout(() => ref.current?.focus(), 50); return () => clearTimeout(t); }, []);
  return <div className="pin-wrap" onClick={() => ref.current?.focus()}>
    <div className="pin-dots" aria-hidden="true">{Array.from({ length: PIN_LENGTH }, (_, i) => <span key={i} className={`pin-dot${i < value.length ? ' on' : ''}${i === value.length ? ' cur' : ''}`} />)}</div>
    <input ref={ref} className="pin-real" type="password" inputMode="numeric" pattern="[0-9]*" autoComplete="off" autoCorrect="off" spellCheck={false}
      maxLength={PIN_LENGTH} value={value} disabled={disabled} aria-label={label}
      onChange={e => { const v = e.target.value.replace(/\D/g, '').slice(0, PIN_LENGTH); onChange(v); if (v.length === PIN_LENGTH) onComplete?.(v); }} />
  </div>;
}
