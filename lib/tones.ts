// One calm colour per contribution, so a member can tell "School fees" from "Shop rent" at a glance.
// Red and honey are left out on purpose: they always mean "missed" and "needs you soon".
const TONES = [['#2c5342', '#ecf3ee'], ['#2f5361', '#e6f1f4'], ['#64404f', '#f9edf1'], ['#484a6b', '#eeeef7'], ['#5a5636', '#f6f3e0']] as const;
export const toneOf = (chainIndex: number) => {
  const [deep, tint] = TONES[Math.max(0, chainIndex - 1) % TONES.length];
  return { '--tone': deep, '--tint': tint } as React.CSSProperties;
};
