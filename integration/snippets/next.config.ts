import type { NextConfig } from "next";

/** Required for the same build to deploy on the web and wrap into Android. */
const nextConfig: NextConfig = {
  output: "export",
  images: { unoptimized: true },
};

export default nextConfig;
