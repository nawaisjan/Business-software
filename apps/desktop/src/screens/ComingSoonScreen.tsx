import { Construction, type LucideIcon } from "lucide-react";
import { EmptyState } from "@business-suite/ui";

export function ComingSoonScreen({ title, icon = Construction }: { title: string; icon?: LucideIcon }) {
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-display text-neutral-900">{title}</h1>
      <EmptyState icon={icon} title="Not built yet" description={`The ${title} screen is next up on the build order.`} />
    </div>
  );
}
