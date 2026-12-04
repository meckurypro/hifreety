import { Loader2 } from 'lucide-react';

/** Presentational "waiting for your transfer" control. State lives in useTransferWatch (in the page). */
export default function TransferWatch({ waiting, timedOut, onStart, onStop, suggested }: {
  waiting: boolean; timedOut: boolean; onStart: () => void; onStop: () => void; suggested?: string;
}) {
  return <div className="watch">
    {suggested && <p className="suggest">Send at least <b>{suggested}</b> to cover your next deduction.</p>}
    {waiting
      ? <div className="waiting" role="status"><Loader2 size={22} className="spin" aria-hidden="true" />
          <div className="grow"><b>Waiting for your transfer…</b><small>This usually takes a few minutes. You can leave this page; your wallet updates once the bank confirms.</small></div>
          <button className="link" onClick={onStop}>Stop</button></div>
      : <button className="btn ok wide" onClick={onStart}>I’ve made the transfer</button>}
    {timedOut && !waiting && <p className="fine" role="status">We haven’t seen your transfer yet. Bank transfers can take longer; your wallet updates automatically when it arrives.</p>}
  </div>;
}
