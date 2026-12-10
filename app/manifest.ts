import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Hifreety Empowerment', short_name: 'Hifreety', description: 'A simpler way to grow your contribution.',
    start_url: '/', scope: '/', display: 'standalone', orientation: 'portrait',
    background_color: '#fafbf6', theme_color: '#0d4a22', lang: 'en-NG',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
