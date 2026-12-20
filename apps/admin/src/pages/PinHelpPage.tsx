import * as React from "react";
import { useMutation } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ShieldAlert } from "lucide-react";
import { Button, Card, Input, Textarea } from "@business-suite/ui";
import { formatLogin } from "@business-suite/core/client";
import type { PinHelp } from "@business-suite/api/admin";
import { FormError, Page } from "../components/Page";
import { CopyButton, WhatsAppButton } from "../components/SendLink";
import { call } from "../lib/api";
import { formatWhen } from "../lib/format";

/**
 * An owner who lost both the PIN and the recovery code sends us the message from the computer's
 * screen. After checking who they are, we give back the one-time code it asked for.
 */
export function PinHelpPage() {
  const [message, setMessage] = React.useState("");
  const read = useMutation({ mutationFn: () => call("pinHelpRead", { message }) });

  if (read.data)
    return (
      <Page title="PIN help">
        <GiveCode
          key={message}
          message={message}
          asked={read.data}
          onDone={() => {
            setMessage("");
            read.reset();
          }}
        />
      </Page>
    );
  return (
    <Page title="PIN help">
      <Card className="max-w-2xl">
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (message.trim() && !read.isPending) read.mutate();
          }}
        >
          <p className="text-body text-neutral-600">
            For an owner who forgot the PIN and has no recovery code. On their computer: Forgot PIN, then "I don't have my code".
            It makes a message to send us on WhatsApp.
          </p>
          <Textarea
            label="Their message"
            rows={6}
            autoFocus
            spellCheck={false}
            placeholder="Paste the whole WhatsApp message here"
            className="font-mono text-caption"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
          />
          <FormError error={read.error} />
          <Button type="submit" className="self-start" isLoading={read.isPending} disabled={!message.trim()}>
            Read message
          </Button>
        </form>
      </Card>
    </Page>
  );
}

function GiveCode({ message, asked, onDone }: { message: string; asked: PinHelp; onDone: () => void }) {
  const [checked, setChecked] = React.useState("");
  const give = useMutation({ mutationFn: () => call("pinHelpCode", { message, checked }) });
  const phone = asked.shop?.login?.includes("@") ? null : asked.shop?.login;

  return (
    <Card className="flex max-w-2xl flex-col gap-5">
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-body">
        <Detail label="Shop">
          {asked.shop ? (
            <Link to={`/shops/${asked.shop.id}`} className="font-medium text-accent-700 hover:underline">
              {asked.shopName}
            </Link>
          ) : (
            asked.shopName
          )}
        </Detail>
        <Detail label="Owner">{asked.ownerName}</Detail>
        <Detail label="Computer">{asked.till}</Detail>
        <Detail label="Asked">{formatWhen(asked.askedAt)}</Detail>
        <Detail label="Code works until">{formatWhen(asked.expiresAt)}</Detail>
        {asked.shop?.login && <Detail label="Login on file">{formatLogin(asked.shop.login)}</Detail>}
      </dl>

      {give.data ? (
        <div className="flex flex-col items-center gap-3 rounded-lg border border-neutral-200 bg-neutral-50 p-5 text-center">
          <p className="text-caption text-neutral-500">The owner types this code on that computer</p>
          <p className="select-all font-mono text-headline font-semibold tracking-wider text-neutral-900">{give.data.code}</p>
          <div className="flex flex-wrap justify-center gap-2">
            <CopyButton text={give.data.code} label="Copy code" />
            <WhatsAppButton
              phone={phone}
              text={`Your Business Suite code: ${give.data.code}\nType it on ${asked.till}, then choose a new PIN.`}
            />
          </div>
          <Button variant="ghost" size="sm" onClick={onDone}>
            Help another owner
          </Button>
        </div>
      ) : (
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (checked.trim() && !give.isPending) give.mutate();
          }}
        >
          <div className="flex gap-3 rounded-lg bg-warning-50 p-4 text-body text-warning-900">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-warning-700" aria-hidden="true" />
            <p>
              Anyone at that computer can send this message. Make sure it is really the owner.{" "}
              {phone
                ? `Call ${formatLogin(phone)} and ask.`
                : asked.shop
                  ? "This shop has no phone number on file."
                  : "This shop isn't online with us, so its name and number can't be checked here."}
            </p>
          </div>
          <Input
            label="How did you check it is the owner?"
            required
            maxLength={200}
            placeholder="e.g. Called the number on file"
            hint="Kept in the activity list with your name."
            value={checked}
            onChange={(e) => setChecked(e.target.value)}
          />
          <FormError error={give.error} />
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={onDone}>
              Back
            </Button>
            <Button type="submit" isLoading={give.isPending} disabled={!checked.trim()}>
              Show the code
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-neutral-500">{label}</dt>
      <dd className="min-w-0 break-words text-neutral-900">{children}</dd>
    </>
  );
}
