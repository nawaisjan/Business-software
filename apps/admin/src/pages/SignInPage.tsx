import * as React from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button, Input, PasswordInput } from "@business-suite/ui";
import { FrontPage } from "../components/FrontPage";
import { FormError } from "../components/Page";
import { call, setSession } from "../lib/api";

export function SignInPage() {
  const client = useQueryClient();
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [code, setCode] = React.useState("");
  const signIn = useMutation({
    mutationFn: () => call("signIn", { email, password, code }),
    onSuccess: (user) => setSession(client, { state: "signedIn", user }),
    // A code works once: the next try needs a new one.
    onError: () => setCode(""),
  });
  const ready = email.trim() && password && code.trim();

  return (
    <FrontPage title="Sign in" hint="For our team only.">
      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (ready && !signIn.isPending) signIn.mutate();
        }}
      >
        <Input
          label="Email"
          type="email"
          autoFocus
          autoComplete="username"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <PasswordInput
          label="Password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          showLabel="Show password"
          hideLabel="Hide password"
        />
        <Input
          label="Code from your phone app"
          autoComplete="one-time-code"
          maxLength={20}
          hint="6 numbers. Lost your phone? Type one of your backup codes."
          value={code}
          onChange={(e) => setCode(e.target.value)}
        />
        <FormError error={signIn.error} />
        <Button type="submit" isLoading={signIn.isPending} disabled={!ready}>
          Sign in
        </Button>
      </form>
    </FrontPage>
  );
}
