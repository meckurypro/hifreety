// Bank codes used for withdrawal requests (Paystack/CBN codes).
export const BANKS: [string, string][] = [['044', 'Access Bank'], ['011', 'First Bank'], ['058', 'GTBank'], ['057', 'Zenith Bank'], ['033', 'UBA'], ['070', 'Fidelity Bank'], ['221', 'Stanbic IBTC'], ['232', 'Sterling Bank'], ['032', 'Union Bank'], ['035', 'Wema Bank'], ['076', 'Polaris Bank'], ['50211', 'Kuda'], ['999992', 'OPay'], ['999991', 'PalmPay'], ['50515', 'Moniepoint']];
export const bankName = (code: string) => BANKS.find(([c]) => c === code)?.[1] ?? code;
