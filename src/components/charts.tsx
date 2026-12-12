"use client";

import { useEffect, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";


/** Cores do tema atual (variáveis CSS), atualizadas ao trocar o tema. */
function useThemeColors() {
  const [colors, setColors] = useState({ accent: "#2b8fff", line: "#22304d", muted: "#9aa6bb" });
  useEffect(() => {
    const read = () => {
      const cs = getComputedStyle(document.documentElement);
      setColors({
        accent: cs.getPropertyValue("--brass").trim() || "#2b8fff",
        line: cs.getPropertyValue("--line").trim() || "#22304d",
        muted: cs.getPropertyValue("--muted").trim() || "#9aa6bb",
      });
    };
    read();
    const observer = new MutationObserver(read);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
    return () => observer.disconnect();
  }, []);
  return colors;
}

export function RevenueChart({ data }: { data: { day: string; total: number }[] }) {
  const c = useThemeColors();
  return (
    <div className="h-64">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data}>
          <defs>
            <linearGradient id="rev" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={c.accent} stopOpacity={0.35} />
              <stop offset="100%" stopColor={c.accent} stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke={c.line} vertical={false} />
          <XAxis dataKey="day" tick={{ fontSize: 11, fill: c.muted }} axisLine={false} tickLine={false} />
          <YAxis
            tick={{ fontSize: 11, fill: c.muted }}
            axisLine={false}
            tickLine={false}
            tickFormatter={(v) => `R$${v}`}
          />
          <Tooltip
            formatter={(v) =>
              Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })
            }
          />
          <Area type="monotone" dataKey="total" stroke={c.accent} fill="url(#rev)" strokeWidth={2} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function StatusChart({ data }: { data: { name: string; qtd: number }[] }) {
  const c = useThemeColors();
  return (
    <div className="h-64">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data}>
          <CartesianGrid stroke={c.line} vertical={false} />
          <XAxis dataKey="name" tick={{ fontSize: 10, fill: c.muted }} axisLine={false} tickLine={false} />
          <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: c.muted }} axisLine={false} tickLine={false} />
          <Tooltip />
          <Bar dataKey="qtd" fill={c.accent} radius={[6, 6, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
