import type * as React from "react";
import { useTranslation } from "react-i18next";
import { Cloud, ShieldCheck, Store } from "lucide-react";

/** The web app's pages outside the shop (sign in, links from our team, a paused shop): what the app is, then the page. */
export function AccountLayout({ title, hint, children }: { title: string; hint?: React.ReactNode; children: React.ReactNode }) {
  const { t } = useTranslation("auth");
  return (
    <div className="grid min-h-screen w-full bg-neutral-50 lg:grid-cols-[minmax(20rem,2fr)_3fr]">
      <aside className="hidden flex-col justify-between bg-sidebar px-10 py-10 text-white lg:flex">
        <div>
          <p className="text-headline font-semibold">Business Suite</p>
          <p className="mt-1 text-body text-sidebar-muted">{t("account.tagline")}</p>
        </div>
        <ul className="flex flex-col gap-5">
          {(
            [
              [Store, "pointShop"],
              [Cloud, "pointAnywhere"],
              [ShieldCheck, "pointSafe"],
            ] as const
          ).map(([Icon, key]) => (
            <li key={key} className="flex items-start gap-3">
              <Icon className="mt-0.5 h-5 w-5 shrink-0 text-white/80" aria-hidden="true" />
              <span className="text-body text-white/90">{t(`account.${key}`)}</span>
            </li>
          ))}
        </ul>
      </aside>

      <main className="flex">
        <div className="m-auto w-full max-w-md px-6 py-12">
          <p className="mb-8 text-headline font-semibold text-neutral-900 lg:hidden">Business Suite</p>
          <h1 className="text-display text-neutral-900">{title}</h1>
          {hint && <p className="mt-1 text-body text-neutral-500">{hint}</p>}
          <div className="mt-8">{children}</div>
        </div>
      </main>
    </div>
  );
}
