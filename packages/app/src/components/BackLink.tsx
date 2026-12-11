import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";

export type BackTarget = { label: string } & ({ to: string } | { onClick: () => void });

const CLASS = "flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-neutral-500 hover:bg-neutral-100";
/** On the phone's coloured top bar. */
const LIGHT_CLASS = "flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white hover:bg-white/15";

/** The round back arrow before a page title: a link (item detail, new sale) or a step back (return forms). */
export function BackLink({ light, ...back }: BackTarget & { light?: boolean }) {
  const className = light ? LIGHT_CLASS : CLASS;
  const icon = <ArrowLeft className="h-5 w-5 rtl:rotate-180" aria-hidden="true" />;
  return "to" in back ? (
    <Link to={back.to} aria-label={back.label} title={back.label} className={className}>
      {icon}
    </Link>
  ) : (
    <button type="button" onClick={back.onClick} aria-label={back.label} title={back.label} className={className}>
      {icon}
    </button>
  );
}
