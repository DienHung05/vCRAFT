import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';
import { apiRewrites, securityHeaders, staticAssetHeaders } from './src/lib/deploy-config';

// Đọc cấu hình theo request ở src/i18n/request.ts.
const withNextIntl = createNextIntlPlugin();

const nextConfig: NextConfig = {
  // Package nội bộ export thẳng mã TypeScript (mô hình just-in-time, xem ARCHITECTURE §3.2)
  transpilePackages: [
    '@vcraft/api-client',
    '@vcraft/contracts',
    '@vcraft/domain',
    '@vcraft/i18n',
    '@vcraft/ui',
    '@vcraft/utils',
  ],
  reactCompiler: true,
  // No `X-Powered-By: Next.js`: it only tells an attacker which framework to probe (OWASP A05).
  poweredByHeader: false,
  // `forbidden()` + `forbidden.tsx` cho trang 403 của khu vực theo vai trò (lib/auth/guard.ts)
  // `inlineCss`: the CSS (~112 KB, ~16 KB compressed) ships inside the HTML instead of render-blocking
  // stylesheet requests that delay the first paint on a slow link (GH#481). Next repeats it in the RSC data,
  // which compression hides (~2 KB). Measured on the home page (Lighthouse mobile, 2026-12-24): first paint
  // 1.2 s inlined, 1.5 s with stylesheet links. The CSP already allows inline styles.
  experimental: { authInterrupts: true, inlineCss: true },
  // The help pages read these guides when they render (`src/lib/help/guides.ts`), so the deployed functions
  // carry them. The path starts at this app and may leave it: the tracing root is the monorepo.
  outputFileTracingIncludes: {
    '/*/huong-dan': ['../../docs/assistant-kb/*.md'],
    '/*/hoi-dap': ['../../docs/assistant-kb/faq.*.md'],
  },
  // Dùng một AGENTS.md duy nhất ở gốc repo, không để `next dev` sinh thêm bản riêng
  agentRules: false,
  // Vercel không có Caddy: Next chuyển tiếp /api/* sang API (Render) và đặt header bảo mật (ADR-16).
  rewrites: async () =>
    apiRewrites(process.env.API_INTERNAL_URL, process.env.NODE_ENV === 'production'),
  headers: async () => [...securityHeaders(), ...staticAssetHeaders()],
};

export default withNextIntl(nextConfig);
