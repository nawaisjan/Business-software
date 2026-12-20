import * as React from "react";
import { Card } from "@business-suite/ui";
import { Brand } from "./Layout";

/** The pages before anyone is signed in: one card in the middle. */
export function FrontPage({ title, hint, children }: { title: string; hint: string; children: React.ReactNode }) {
  React.useEffect(() => {
    document.title = `${title} · Business Suite Admin`;
  }, [title]);
  return (
    <main className="flex min-h-dvh items-center justify-center bg-neutral-50 px-4 py-10">
      <div className="w-full max-w-md">
        <Brand className="mb-6 justify-center" />
        <Card className="p-6 sm:p-8">
          <h1 className="text-headline text-neutral-900">{title}</h1>
          <p className="mb-6 mt-1 text-body text-neutral-500">{hint}</p>
          {children}
        </Card>
      </div>
    </main>
  );
}
