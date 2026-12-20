import type { Metadata, Viewport } from "next";
import { WalletProvider } from "@/components/WalletContext";
import { WalletModal } from "@/components/WalletModal";
import "./globals.css";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  minimumScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#09090b" },
    { media: "(prefers-color-scheme: light)", color: "#f4f4f5" },
  ],
};

export const metadata: Metadata = {
  title: "YieldX — 24/7 Tokenized-Stock Basis Vault",
  description:
    "Earn delta-neutral funding yield on tokenized stocks. Powered by Elysium Precompiles (EL1Read & ElysiumCoreWriter), Hyperliquid HIP-3, and CoinGecko Pro API.",
  manifest: "/manifest.json",
  openGraph: {
    title: "YieldX — 24/7 Tokenized-Stock Basis Vault",
    description:
      "Earn delta-neutral funding yield on tokenized stocks, crypto, indices, commodities, and pre-IPO markets. Powered by Elysium Precompiles & CoinGecko Pro.",
    siteName: "YieldX",
    type: "website",
    images: [
      {
        url: "/og-image.png",
        width: 1200,
        height: 630,
        alt: "YieldX — 24/7 Delta-Neutral Basis Vaults on Elysium",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "YieldX — 24/7 Tokenized-Stock Basis Vault",
    description:
      "Earn delta-neutral funding yield on tokenized stocks across 360+ live markets. Zero price risk.",
    images: ["/og-image.png"],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "YieldX",
  },
  icons: {
    icon: [
      { url: "/icons/icon.svg", type: "image/svg+xml" },
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: [{ url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
  },
};

const themeInitScript = `
(function() {
  try {
    var t = localStorage.getItem('yieldx-theme');
    var root = document.documentElement;
    if (t === 'light') {
      root.classList.remove('dark');
      root.classList.add('light');
    } else {
      root.classList.remove('light');
      root.classList.add('dark');
    }
  } catch (e) {}
  try {
    var preventZoom = function(e) { e.preventDefault(); };
    document.addEventListener('gesturestart', preventZoom, { passive: false });
    document.addEventListener('gesturechange', preventZoom, { passive: false });
    document.addEventListener('gestureend', preventZoom, { passive: false });
  } catch (e) {}
})();
`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className="dark"
      suppressHydrationWarning
    >
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap"
        />
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className="min-h-screen bg-canvas font-sans text-fg antialiased">
        <WalletProvider>
          {children}
          <WalletModal />
        </WalletProvider>
      </body>
    </html>
  );
}
