"use client";

import dynamic from "next/dynamic";

export const RevenueChart = dynamic(() => import("./charts").then((m) => m.RevenueChart), {
  ssr: false,
  loading: () => <div className="h-64" />,
});

export const StatusChart = dynamic(() => import("./charts").then((m) => m.StatusChart), {
  ssr: false,
  loading: () => <div className="h-64" />,
});
