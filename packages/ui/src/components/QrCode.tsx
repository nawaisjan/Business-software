import * as React from "react";
import { encode } from "uqr";

/** A QR code for `value`, drawn as one SVG path (crisp at any size, dark on white so phone cameras read it). */
export function QrCode({ value, label, className }: { value: string; label: string; className?: string }) {
  const { path, size } = React.useMemo(() => {
    const { data, size } = encode(value, { ecc: "M", border: 2 });
    let d = "";
    data.forEach((row, y) => row.forEach((dark, x) => dark && (d += `M${x} ${y}h1v1h-1z`)));
    return { path: d, size };
  }, [value]);
  return (
    <svg role="img" aria-label={label} viewBox={`0 0 ${size} ${size}`} shapeRendering="crispEdges" className={className}>
      <rect width={size} height={size} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  );
}
