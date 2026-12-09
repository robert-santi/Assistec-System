"use client";

import Link from "next/link";
import { OS_FLOW, OS_STATUS, type OsStatus } from "@/lib/constants";
import { PriorityBadge } from "./status-badge";

type CardOs = {
  id: string;
  number: string;
  status: string;
  priority: string;
  customer: string;
  device: string;
  totalLabel: string;
};

export function OsBoard({ items }: { items: CardOs[] }) {
  return (
    <div className="flex gap-3 overflow-x-auto pb-4">
      {OS_FLOW.map((status) => {
        const col = items.filter((i) => i.status === status);
        return (
          <div key={status} className="w-64 shrink-0 rounded-2xl bg-paper-2/70 p-3">
            <div className="mb-3 flex items-center justify-between">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">
                {OS_STATUS[status as OsStatus].label}
              </p>
              <span className="text-xs font-semibold text-ink">{col.length}</span>
            </div>
            <div className="space-y-2">
              {col.map((os) => (
                <Link
                  key={os.id}
                  href={`/os/${os.id}`}
                  className="block rounded-xl border border-line bg-card p-3 hover:border-brass"
                >
                  <p className="text-xs font-semibold text-brass">{os.number}</p>
                  <p className="mt-1 text-sm font-medium text-ink">{os.customer}</p>
                  <p className="text-xs text-muted">{os.device}</p>
                  <div className="mt-2 flex items-center justify-between">
                    <PriorityBadge priority={os.priority} />
                    <span className="text-xs font-medium">{os.totalLabel}</span>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
