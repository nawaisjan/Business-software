import * as React from "react";
import { Button, Card, CardTitle, Checkbox, Input, SkeletonCard, Textarea } from "@business-suite/ui";
import { formatLogin } from "@business-suite/core/client";
import type { AdminSettings } from "@business-suite/api/admin";
import { FormError, Page, QueryView } from "../components/Page";
import { useCall, useChange } from "../lib/api";
import { useMay } from "../lib/session";

export function SettingsPage() {
  const settings = useCall("settingsGet", {});
  return (
    <Page title="Settings">
      <QueryView query={settings} loading={<SkeletonCard className="h-72 max-w-2xl" />}>
        {(saved) => <SettingsForm key={JSON.stringify(saved)} saved={saved} />}
      </QueryView>
    </Page>
  );
}

/** What every shop pays and how long it gets. A shop's own price is set on the shop's page. */
function SettingsForm({ saved }: { saved: AdminSettings }) {
  const maySave = useMay("settingsSave");
  const [price, setPrice] = React.useState(String(saved.monthlyPrice || ""));
  const [howToPay, setHowToPay] = React.useState(saved.howToPay);
  const [whatsApp, setWhatsApp] = React.useState(formatLogin(saved.whatsApp));
  const [trialDays, setTrialDays] = React.useState(String(saved.trialDays));
  const [warningDays, setWarningDays] = React.useState(String(saved.warningDays));
  const [autoStop, setAutoStop] = React.useState(saved.autoStop);
  const save = useChange("settingsSave", { done: "Settings saved" });
  const next: AdminSettings = {
    monthlyPrice: Number(price),
    howToPay: howToPay.trim(),
    whatsApp: whatsApp.trim(),
    trialDays: Number(trialDays),
    warningDays: Number(warningDays),
    autoStop,
  };
  const changed = JSON.stringify(next) !== JSON.stringify({ ...next, ...saved, whatsApp: formatLogin(saved.whatsApp) });

  return (
    <form
      noValidate
      className="flex max-w-2xl flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (changed && !save.isPending) save.mutate(next);
      }}
    >
      <fieldset disabled={!maySave} className="flex flex-col gap-5">
        <Card className="flex flex-col gap-4">
          <CardTitle>Price and payment</CardTitle>
          <Input
            label="Price per month (Rs)"
            type="number"
            min={0}
            inputMode="decimal"
            placeholder="e.g. 2000"
            hint="One price for every shop. You can give a shop its own price on its page."
            value={price}
            onChange={(e) => setPrice(e.target.value)}
          />
          <Textarea
            label="How to pay"
            rows={4}
            placeholder={"e.g.\nJazzCash: 0300 1234567 (Ali Khan)\nMeezan Bank: 0123 4567 8910"}
            hint="Owners see this in their app when it is time to pay."
            value={howToPay}
            onChange={(e) => setHowToPay(e.target.value)}
          />
          <Input
            label="Our WhatsApp number"
            inputMode="tel"
            placeholder="0300 1234567"
            hint="Owners message this number for help."
            value={whatsApp}
            onChange={(e) => setWhatsApp(e.target.value)}
          />
        </Card>
        <Card className="flex flex-col gap-4">
          <CardTitle>Trial and late shops</CardTitle>
          <div className="grid gap-4 sm:grid-cols-2">
            <Input
              label="Free trial (days)"
              type="number"
              min={1}
              max={90}
              hint="For shops that join from now on."
              value={trialDays}
              onChange={(e) => setTrialDays(e.target.value)}
            />
            <Input
              label="Extra days after the end (days)"
              type="number"
              min={0}
              max={60}
              hint="The shop still works, and sees a reminder."
              value={warningDays}
              onChange={(e) => setWarningDays(e.target.value)}
            />
          </div>
          <Checkbox
            label="Stop unpaid shops by itself"
            hint="After the extra days, the shop pauses online until it pays. Computers with the app can always sell. When this is off, only you stop a shop."
            checked={autoStop}
            onChange={(e) => setAutoStop(e.target.checked)}
          />
        </Card>
      </fieldset>
      <FormError error={save.error} />
      {maySave ? (
        <Button type="submit" className="self-start" isLoading={save.isPending} disabled={!changed}>
          Save settings
        </Button>
      ) : (
        <p className="text-caption text-neutral-500">Only an admin can change these.</p>
      )}
    </form>
  );
}
