import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    // Report ESB satu bulan sekitar 150 KB; batas 5 MB memberi ruang untuk outlet yang lebih ramai.
    serverActions: { bodySizeLimit: "5mb" },
  },
};

export default nextConfig;
