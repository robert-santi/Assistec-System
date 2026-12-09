"use client";

import { Download } from "lucide-react";
import { useEffect, useState } from "react";

type PromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

export function useInstallApp() {
  const [prompt, setPrompt] = useState<PromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [ios, setIos] = useState(false);

  useEffect(() => {
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      ("standalone" in navigator && Boolean((navigator as Navigator & { standalone?: boolean }).standalone));
    setInstalled(standalone);
    const ua = navigator.userAgent;
    setIos(/iPhone|iPad|iPod/.test(ua) && !standalone);

    const onPrompt = (e: Event) => {
      e.preventDefault();
      setPrompt(e as PromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setPrompt(null);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  async function install() {
    if (!prompt) return;
    await prompt.prompt();
    const choice = await prompt.userChoice;
    if (choice.outcome === "accepted") {
      setInstalled(true);
      setPrompt(null);
    }
  }

  return { prompt, installed, ios, install };
}

export function PwaRegister() {
  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  }, []);
  return null;
}

export function InstallButton({ compact = false }: { compact?: boolean }) {
  const { prompt, installed, ios, install } = useInstallApp();
  if (installed) return null;

  if (ios) {
    return (
      <p className="text-[11px] leading-snug text-muted">
        No iPhone: toque em <strong className="text-ink">Compartilhar</strong> e depois{" "}
        <strong className="text-ink">Adicionar à Tela de Início</strong>.
      </p>
    );
  }

  if (!prompt) return null;

  return (
    <button
      type="button"
      onClick={install}
      className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-xl bg-brass px-3 text-xs font-semibold text-white"
    >
      <Download size={14} />
      {compact ? "Instalar" : "Instalar no celular ou PC"}
    </button>
  );
}
