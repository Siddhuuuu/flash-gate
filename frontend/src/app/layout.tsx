import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono, Sora } from "next/font/google";
import "./globals.css";
import { AuthProvider } from "@/lib/auth-context";
import { SoundProvider } from "@/lib/feedback";
import BottomTabBar from "@/components/shared/BottomTabBar";
import BackendWakeBanner from "@/components/shared/BackendWakeBanner";
import { Toaster } from "sonner";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter-next",
  display: "swap",
});

const sora = Sora({
  subsets: ["latin"],
  weight: ["400", "600", "700", "800"],
  variable: "--font-sora-next",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-jetbrains-next",
  display: "swap",
});

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  viewportFit: "cover",
  themeColor: "#09090B",
};

export const metadata: Metadata = {
  title: "FlashGate — Nocturnal Ticket Drops",
  description:
    "Live flash-sale drops with fair FIFO waiting rooms and zero-oversell inventory.",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: "/icon.svg",
    apple: "/icon.svg",
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "FlashGate",
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      className={`${inter.variable} ${sora.variable} ${jetbrainsMono.variable}`}
      suppressHydrationWarning
    >
      <body className="bg-noise min-h-[100dvh] bg-[#09090B] font-sans text-[#F5F5F4] antialiased">
        <SoundProvider>
          <AuthProvider>
            {children}
            <BackendWakeBanner />
            <BottomTabBar />
            <Toaster
              theme="dark"
              toastOptions={{
                style: {
                  background: "#111114",
                  border: "1px solid rgba(255, 255, 255, 0.12)",
                  color: "#F5F5F4",
                  fontFamily: "var(--font-inter-next), Inter, system-ui, sans-serif",
                  fontSize: "14px",
                },
              }}
              position="bottom-right"
            />
          </AuthProvider>
        </SoundProvider>
      </body>
    </html>
  );
}