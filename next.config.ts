import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  compress: true,
  output: "standalone",
  // Build enxuto: o ambiente de build tem limite de memória da célula e o
  // next build morria por OOM. Sem sourcemaps de produção e com compilação
  // serializada, o pico de memória cai sem mudar o comportamento do app.
  productionBrowserSourceMaps: false,
  // Sem isso o tracing do standalone arrasta dist/ (instaladores antigos)
  // para dentro do pacote.
  outputFileTracingExcludes: { "*": ["./dist/**", "./.git/**"] },
  serverExternalPackages: ["@prisma/client", "bcryptjs", "pdf-lib", "nodemailer", "exceljs", "node-forge", "xml-crypto"],
  experimental: {
    optimizePackageImports: ["lucide-react", "recharts", "date-fns"],
    serverActions: { bodySizeLimit: "4mb" },
    cpus: 1,
    workerThreads: false,
    webpackMemoryOptimizations: true,
    parallelServerCompiles: false,
    parallelServerBuildTraces: false,
    serverSourceMaps: false,
  },
  async headers() {
    return [
      {
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
      {
        source: "/icon.png",
        headers: [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }],
      },
      {
        source: "/icon-192.png",
        headers: [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }],
      },
    ];
  },
};

export default nextConfig;
