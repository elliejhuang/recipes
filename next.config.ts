import type { NextConfig } from "next";

// Only our own Supabase Storage photos go through the image optimizer — they're
// full-size phone shots (2–4 MB), resized here to what the screen needs.
// Images from recipe sites are left alone, so the optimizer can't be used as
// an open proxy for any host on the internet.
const supabaseHost = process.env.NEXT_PUBLIC_SUPABASE_URL
  ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).hostname
  : null;

const nextConfig: NextConfig = {
  images: {
    qualities: [75],
    formats: ["image/avif", "image/webp"],
    minimumCacheTTL: 60 * 60 * 24 * 30,
    remotePatterns: supabaseHost
      ? [{ protocol: "https", hostname: supabaseHost, pathname: "/storage/v1/object/public/**" }]
      : [],
  },
};

export default nextConfig;
