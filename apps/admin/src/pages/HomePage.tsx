import { Link, useNavigate } from "react-router-dom";
import { CheckCircle2, ChevronRight, Store } from "lucide-react";
import { Card, CardTitle, cn, EmptyState, SkeletonCard, SkeletonList, STAT_CELL, Stat, StatCard } from "@business-suite/ui";
import { SHOP_STATUSES, type AdminHome, type ShopRow } from "@business-suite/api/admin";
import { Page, QueryView } from "../components/Page";
import { StatusBadge } from "../components/ShopStatus";
import { useCall } from "../lib/api";
import { agoInText, formatDay, STATUS_LABEL, timeLeft } from "../lib/format";

/** What to do today: how many shops are where, who needs a call, and who just joined. */
export function HomePage() {
  const home = useCall("home", {});
  return (
    <Page title="Home">
      <QueryView
        query={home}
        loading={
          <div className="flex flex-col gap-5">
            <SkeletonCard />
            <SkeletonList className="rounded-xl bg-white shadow-sm ring-1 ring-neutral-900/5" />
          </div>
        }
      >
        {(data) => (
          <>
            <StatCard className="sm:grid-cols-4">
              {SHOP_STATUSES.map((status) => (
                <Link key={status} to={`/shops?status=${status}`} className={STAT_CELL}>
                  <Stat
                    label={STATUS_LABEL[status]}
                    value={data.counts[status]}
                    tone={status === "late" && data.counts.late > 0 ? "negative" : "neutral"}
                  />
                </Link>
              ))}
            </StatCard>
            <div className="grid items-start gap-5 lg:grid-cols-[3fr_2fr]">
              <ShopList
                title="Needs a call"
                rows={data.attention}
                line={(shop) => attentionLine(shop)}
                empty={
                  <EmptyState
                    compact
                    icon={CheckCircle2}
                    title="Nobody to call"
                    description="Late shops, trials about to end and quiet shops show here."
                  />
                }
              />
              <ShopList
                title="New shops"
                note={`${data.joinedThisMonth} in the last 30 days`}
                rows={data.newest}
                line={(shop) => `Joined ${agoInText(shop.createdAt)}`}
                empty={
                  <EmptyState compact icon={Store} title="No shops yet" description="A shop shows here as soon as it signs up." />
                }
              />
            </div>
          </>
        )}
      </QueryView>
    </Page>
  );
}

function attentionLine(shop: AdminHome["attention"][number]): string {
  if (shop.why === "late")
    return `${shop.hasPaid ? "Paid until" : "Trial ended"} ${formatDay(shop.lastDay!)} · ${timeLeft(shop)}`;
  if (shop.why === "trialEnding") return `Trial ends ${formatDay(shop.lastDay!)} · ${timeLeft(shop)}`;
  return shop.lastOnlineAt ? `Last online ${agoInText(shop.lastOnlineAt)}` : "Never came online";
}

function ShopList<T extends ShopRow>({
  title,
  note,
  rows,
  line,
  empty,
}: {
  title: string;
  note?: string;
  rows: T[];
  line: (shop: T) => string;
  empty: React.ReactNode;
}) {
  const navigate = useNavigate();
  return (
    <Card className="overflow-hidden p-0">
      <div className="flex items-baseline justify-between gap-3 px-5 py-4">
        <CardTitle>{title}</CardTitle>
        {note && <span className="text-caption text-neutral-500">{note}</span>}
      </div>
      {rows.length === 0 ? (
        <div className="border-t border-neutral-100">{empty}</div>
      ) : (
        <ul>
          {rows.map((shop) => (
            <li key={shop.id} className="border-t border-neutral-100">
              <button
                type="button"
                onClick={() => navigate(`/shops/${shop.id}`)}
                className={cn(STAT_CELL, "w-full flex-row items-center gap-3 px-5 py-3")}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-body font-medium text-neutral-900">{shop.name}</span>
                  <span className="block text-caption text-neutral-500">{line(shop)}</span>
                </span>
                <StatusBadge status={shop.status} />
                <ChevronRight className="h-4 w-4 shrink-0 text-neutral-300" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
