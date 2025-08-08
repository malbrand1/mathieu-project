
/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  experimental: { appDir: true },
  // No special headers are required for camera; Vercel serves over HTTPS.
};
export default nextConfig;
