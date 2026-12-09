"use client";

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

export function RevenueChart({ data }: { data: { day: string; total: number }[] }) {
  return (
    <div className="h-64">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data}>
          <defs>
            <linearGradient id="rev" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#2b8fff" stopOpacity={0.35} />
              <stop offset="100%" stopColor="#2b8fff" stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="#243049" vertical={false} />
          <XAxis dataKey="day" tick={{ fontSize: 11, fill: "#9aa6bb" }} axisLine={false} tickLine={false} />
          <YAxis
            tick={{ fontSize: 11, fill: "#9aa6bb" }}
            axisLine={false}
            tickLine={false}
            tickFormatter={(v) => `R$${v}`}
          />
          <Tooltip
            formatter={(v) =>
              Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })
            }
          />
          <Area type="monotone" dataKey="total" stroke="#2b8fff" fill="url(#rev)" strokeWidth={2} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function StatusChart({ data }: { data: { name: string; qtd: number }[] }) {
  return (
    <div className="h-64">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data}>
          <CartesianGrid stroke="#243049" vertical={false} />
          <XAxis dataKey="name" tick={{ fontSize: 10, fill: "#9aa6bb" }} axisLine={false} tickLine={false} />
          <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#9aa6bb" }} axisLine={false} tickLine={false} />
          <Tooltip />
          <Bar dataKey="qtd" fill="#2b8fff" radius={[6, 6, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
