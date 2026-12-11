import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { cn } from "@business-suite/ui";
import { useSeen } from "../lib/use-seen";
import { initialsOf, tintOf } from "./NameAvatar";

/**
 * An item's picture, or a tile with its initials. The picture is fetched only when the tile
 * comes into view, and cached per item version (a changed picture has a new version).
 */
export function ItemThumb({
  item,
  className,
}: {
  item: { id: string; name: string; hasImage: boolean; version: number };
  className?: string;
}) {
  const [ref, seen] = useSeen<HTMLDivElement>();
  const [broken, setBroken] = React.useState(false);
  const { data: image } = useQuery({
    queryKey: ["item-image", item.id, item.version],
    queryFn: () => window.api.getItemImage(item.id),
    enabled: item.hasImage && seen,
    staleTime: Infinity,
    gcTime: 30 * 60_000,
  });
  const src = item.hasImage && image && !broken ? `data:image/jpeg;base64,${image}` : null;
  return (
    <div
      ref={ref}
      aria-hidden="true"
      className={cn(
        "flex shrink-0 items-center justify-center overflow-hidden font-semibold",
        src ? "bg-neutral-100" : tintOf(item.name),
        className,
      )}
    >
      {src ? (
        <img src={src} alt="" decoding="async" onError={() => setBroken(true)} className="h-full w-full object-cover" />
      ) : (
        initialsOf(item.name)
      )}
    </div>
  );
}
