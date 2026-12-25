import { APP_TITLE, SERVICE_NAME } from '../../lib/name';

// 이름이 빌드마다 달라 빌드할 때 만든다
export const prerender = true;

const icon = (size: number, purpose?: string) => ({ src: `icon-${size}.png`, sizes: `${size}x${size}`, type: 'image/png', purpose });

export const GET = () =>
  new Response(
    JSON.stringify({
      id: '/effective-spork/', name: APP_TITLE, short_name: __SYNC__ ? SERVICE_NAME : '열차점검 시험', lang: 'ko',
      start_url: '/effective-spork/', scope: '/effective-spork/', display: 'standalone',
      background_color: '#eef0f2', theme_color: '#d9dcdf',
      icons: [icon(192), icon(512), icon(512, 'maskable')]
    }),
    { headers: { 'content-type': 'application/manifest+json' } }
  );
