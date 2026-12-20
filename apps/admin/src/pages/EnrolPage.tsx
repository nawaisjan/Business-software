import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useParams } from "react-router-dom";
import { Button, ErrorState, Input, Loading, PasswordInput, QrCode, Skeleton } from "@business-suite/ui";
import type { AdminCalls, EnrolProof, EnrolStart } from "@business-suite/api/admin";
import { FrontPage } from "../components/FrontPage";
import { FormError } from "../components/Page";
import { CopyButton } from "../components/SendLink";
import { call, errorText, setSession } from "../lib/api";

/** The very first admin: the setup code from the server's settings, then their password and phone app. */
export function EnrolPage() {
  const [setupCode, setSetupCode] = React.useState("");
  const start = useMutation({ mutationFn: () => call("enrolStart", { setupCode }) });

  if (start.data) return <EnrolForm proof={{ setupCode }} start={start.data} />;
  return (
    <FrontPage title="Set up the panel" hint="Type the setup code from the server's settings (ADMIN_SETUP_CODE).">
      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (setupCode.trim() && !start.isPending) start.mutate();
        }}
      >
        <PasswordInput
          label="Setup code"
          autoFocus
          autoComplete="off"
          value={setupCode}
          onChange={(e) => setSetupCode(e.target.value)}
          showLabel="Show code"
          hideLabel="Hide code"
        />
        <FormError error={start.error} />
        <Button type="submit" isLoading={start.isPending} disabled={!setupCode.trim()}>
          Continue
        </Button>
      </form>
    </FrontPage>
  );
}

/** A team member's link: to join, or to set up a new phone or password. */
export function JoinPage() {
  const { link } = useParams();
  const proof = { link: link! };
  // Asked once: every answer is a new secret, and the QR code on screen must stay the one that was scanned.
  const start = useQuery({
    queryKey: ["enrolStart", link],
    queryFn: () => call("enrolStart", proof),
    staleTime: Infinity,
    retry: false,
  });

  if (start.data) return <EnrolForm proof={proof} start={start.data} />;
  return (
    <FrontPage title="Join the team" hint="Set your password and your phone app.">
      {start.error ? (
        <ErrorState compact title="This link can't be used" description={errorText(start.error)} />
      ) : (
        <Loading label="Opening your link">
          <Skeleton className="h-48 w-full" />
        </Loading>
      )}
    </FrontPage>
  );
}

function EnrolForm({ proof, start }: { proof: EnrolProof; start: EnrolStart }) {
  const [name, setName] = React.useState(start.name ?? "");
  const [email, setEmail] = React.useState(start.email ?? "");
  const [password, setPassword] = React.useState("");
  const [code, setCode] = React.useState("");
  const finish = useMutation({
    mutationFn: () => call("enrolFinish", { ...proof, name, email, password, code, ticket: start.ticket }),
  });
  const ready = name.trim() && email.trim() && password && code.trim();

  if (finish.data) return <BackupCodes done={finish.data} />;
  return (
    <FrontPage title={start.name ? `Welcome, ${start.name}` : "Make your login"} hint="You need your phone for this.">
      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (ready && !finish.isPending) finish.mutate();
        }}
      >
        <Input
          label="Your name"
          autoFocus={!start.name}
          autoComplete="name"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <Input
          label="Email"
          type="email"
          autoComplete="username"
          disabled={start.email != null}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <PasswordInput
          label="New password"
          autoFocus={!!start.name}
          autoComplete="new-password"
          hint="At least 12 letters or numbers."
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          showLabel="Show password"
          hideLabel="Hide password"
        />
        <div className="flex gap-4 rounded-lg border border-neutral-200 p-4 max-sm:flex-col max-sm:items-center">
          <QrCode
            value={start.authenticatorUrl}
            label="QR code for your phone app"
            className="h-32 w-32 shrink-0 rounded border border-neutral-200"
          />
          <div className="min-w-0 text-caption text-neutral-600">
            <p className="text-body font-medium text-neutral-900">Scan this with your phone</p>
            <p className="mt-1">Use Google Authenticator, or any app like it. Can't scan? Type this in the app:</p>
            <p className="mt-1.5 select-all break-all font-mono text-neutral-800">{start.secret}</p>
          </div>
        </div>
        <Input
          label="6 numbers the app shows"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={7}
          value={code}
          onChange={(e) => setCode(e.target.value)}
        />
        <FormError error={finish.error} />
        <Button type="submit" isLoading={finish.isPending} disabled={!ready}>
          Save and sign in
        </Button>
      </form>
    </FrontPage>
  );
}

/** Shown this one time: the way in when the phone is lost. */
function BackupCodes({ done }: { done: AdminCalls["enrolFinish"]["output"] }) {
  const client = useQueryClient();
  const navigate = useNavigate();
  return (
    <FrontPage
      title="Keep these backup codes"
      hint="If you lose your phone, each code lets you in one time. You won't see them again."
    >
      <ul className="grid grid-cols-2 gap-2 rounded-lg bg-neutral-50 p-4 font-mono text-caption text-neutral-900 max-sm:grid-cols-1">
        {done.backupCodes.map((code) => (
          <li key={code} className="select-all">
            {code}
          </li>
        ))}
      </ul>
      <div className="mt-4 flex justify-end gap-2">
        <CopyButton text={done.backupCodes.join("\n")} label="Copy codes" />
        <Button
          size="sm"
          onClick={() => {
            setSession(client, { state: "signedIn", user: done.user });
            navigate("/", { replace: true });
          }}
        >
          I saved them
        </Button>
      </div>
    </FrontPage>
  );
}
