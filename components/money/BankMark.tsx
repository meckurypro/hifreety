import { bankLogo } from '@/components/foodie/foodie-utils';

const COLOURS: [RegExp, string][] = [[/opay/i, '#2f9e7e'], [/palmpay/i, '#7550b8'], [/kuda/i, '#5b3f86'], [/gtb|guaranty/i, '#c2693a'], [/access/i, '#c07a3c'], [/zenith/i, '#a94a4a'], [/uba|united bank/i, '#b04a44'], [/first bank/i, '#34557a'], [/fcmb|first city/i, '#66478c'], [/fidelity/i, '#3f7a56'], [/sterling/i, '#a8514f'], [/wema|alat/i, '#874a76'], [/union/i, '#3b7299'], [/stanbic/i, '#3c5a9a'], [/polaris/i, '#7a5296'], [/titan/i, '#4a4a4a']];

/** A bank's logo when we have one, otherwise its initials in its own colour. Always beside the bank's name. */
export default function BankMark({ name, size = 44 }: { name: string; size?: number }) {
  const logo = bankLogo(name);
  if (logo) return <img className="bank-mark" src={logo} alt="" width={size} height={size} style={{ width: size, height: size }} />;
  const words = name.replace(/^OPay.*/i, 'OPay').replace(/\(.*?\)/g, ' ').split(/[^A-Za-z0-9]+/).filter(w => w && !/^(bank|plc|limited|ltd|mfb|microfinance|nigeria|of|the|for)$/i.test(w));
  const initials = (words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? 'B').slice(0, 2)).toUpperCase();
  return <span className="bank-mark" aria-hidden="true" style={{ width: size, height: size, fontSize: size * .34, background: COLOURS.find(([r]) => r.test(name))?.[1] ?? '#5f6f67' }}>{initials}</span>;
}
