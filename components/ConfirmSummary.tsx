/** Money summary shown before a wallet charge: amount, balance before and after, and what happens next. */
export default function ConfirmSummary({ amount, balance, next, naira }: { amount: number; balance: number; next?: string; naira: (kobo: number) => string }) {
  return <>
    <div className="kvs">
      <div className="kv strong"><span>Taken from your wallet</span><b>{naira(amount)}</b></div>
      <div className="kv"><span>Wallet now</span><b>{naira(balance)}</b></div>
      <div className="kv strong"><span>Wallet after</span><b>{naira(Math.max(0, balance - amount))}</b></div>
    </div>
    {next && <p className="next"><b>What happens next</b><br />{next}</p>}
  </>;
}
