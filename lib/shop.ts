// The marketing site (repo hifreetie). Its built-in product photos live there, so next.config.ts allows images from it.
export const SHOP_URL = 'https://hifreetie.vercel.app';
export const shopImage = (url: string | null) => url && (url.startsWith('/') ? SHOP_URL + url : url);
export const cleanMoney = (v: string) => v.replace(/[^0-9.]/g, '');
export const showMoney = (v: string) => { const [a, b] = v.split('.'); return a.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (b === undefined ? '' : `.${b}`); };
