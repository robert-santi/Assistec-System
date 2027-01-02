import type { Metadata, Viewport } from "next";
import { Poppins } from "next/font/google";
import { Toaster } from "sonner";
import { PwaRegister } from "@/components/pwa";
import { UpdateModal } from "@/components/update-modal";
import "./globals.css";

const poppins = Poppins({
  variable: "--font-poppins",
  subsets: ["latin"],
  weight: ["400", "600", "700"],
});

export const metadata: Metadata = {
  title: {
    default: "Assistec System — Gestão Completa para sua Empresa",
    template: "%s · Assistec System",
  },
  description:
    "Assistec System — Gestão Completa para sua Empresa: ordens de serviço, estoque, caixa e financeiro num só lugar.",
  icons: { icon: "/icon-192.png", apple: "/icon-192.png" },
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "Assistec System",
    statusBarStyle: "black-translucent",
  },
  applicationName: "Assistec System",
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  themeColor: "#06080f",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="pt-BR"
      data-theme="azul"
      suppressHydrationWarning
      className={`${poppins.variable} h-full antialiased`}
    >
      <body className="grain min-h-full font-sans">
        {/* Aplica o tema salvo antes da primeira pintura (sem piscar). */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              "try{var t=localStorage.getItem('assistec-theme');if(['azul','verde','roxo','ambar','claro'].indexOf(t)>=0)document.documentElement.dataset.theme=t;if(window.assistec&&window.assistec.setTitleBarTheme)window.assistec.setTitleBarTheme(t);}catch(e){}",
          }}
        />
        {children}
        {/* Tela de atualização (só desktop): modal bonito no lugar do
            dialog nativo; na web não renderiza nada. */}
        <UpdateModal />
        <PwaRegister />
        <Toaster richColors position="top-right" />
      </body>
    </html>
  );
}
