/** @type {import('next').NextConfig} */
const nextConfig = {
  serverExternalPackages: ["pdfkit", "sharp"], // pdfkit lê arquivos de fonte (.afm) do próprio pacote; não pode ser embutido
  reactStrictMode: true,
  images: { qualities: [75, 90], remotePatterns: [{ protocol: "https", hostname: "**" }] },
};
export default nextConfig;
