// One calm colour per contribution, so a member can tell "School fees" from "Shop rent" at a glance.
// Red and honey are left out on purpose: they always mean "missed" and "needs you soon".
const TONES = [['#0f4a2b', '#e6f2e2'], ['#0d4355', '#e6f1f4'], ['#5a1f3c', '#f9edf1'], ['#34365f', '#eeeef7'], ['#4d4a15', '#f6f3e0']] as const;
export const toneOf = (chainIndex: number) => {
  const [deep, tint] = TONES[Math.max(0, chainIndex - 1) % TONES.length];
  return { '--tone': deep, '--tint': tint } as React.CSSProperties;
};
