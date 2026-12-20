import * as React from "react";
import { ConfirmDialog, Input } from "@business-suite/ui";
import type { SendLink, ShopDetail } from "@business-suite/api/admin";
import { toRupees } from "@business-suite/types";
import { FormModal } from "../../components/FormModal";
import { SendLinkModal } from "../../components/SendLink";
import { errorText, useChange } from "../../lib/api";
import { formatDay } from "../../lib/format";

/** The actions of a shop's page, each in its own small dialog. */
interface ShopDialogProps {
  shop: ShopDetail;
  onClose: () => void;
}

export function GiveDays({ shop, onClose }: ShopDialogProps) {
  const [days, setDays] = React.useState("7");
  const give = useChange("shopGiveDays", { done: "More days given", onSuccess: onClose });
  return (
    <FormModal
      title="Give more days"
      description={`${shop.name}, now until ${formatDay(shop.lastDay!)}. No payment is recorded.`}
      saveLabel="Give days"
      isSaving={give.isPending}
      error={give.error}
      onSubmit={() => give.mutate({ shopId: shop.id, seenLastDay: shop.lastDay, days: Number(days) })}
      onClose={onClose}
    >
      <Input
        label="Days"
        type="number"
        min={1}
        max={365}
        required
        data-autofocus
        value={days}
        onChange={(e) => setDays(e.target.value)}
      />
    </FormModal>
  );
}

export function SetPrice({ shop, onClose }: ShopDialogProps) {
  const [price, setPrice] = React.useState(shop.ownPrice ? String(toRupees(shop.monthlyPrice)) : "");
  const save = useChange("shopSetPrice", { done: "Price saved", onSuccess: onClose });
  return (
    <FormModal
      title="Change price"
      description={shop.name}
      saveLabel="Save price"
      isSaving={save.isPending}
      error={save.error}
      onSubmit={() => save.mutate({ shopId: shop.id, monthlyPrice: price.trim() ? Number(price) : null })}
      onClose={onClose}
    >
      <Input
        label="Price per month (Rs)"
        type="number"
        min={0}
        inputMode="decimal"
        data-autofocus
        hint="Leave it empty for the usual price."
        value={price}
        onChange={(e) => setPrice(e.target.value)}
      />
    </FormModal>
  );
}

export function StopShop({ shop, onClose }: ShopDialogProps) {
  const [reason, setReason] = React.useState("");
  const stop = useChange("shopStop", { done: `${shop.name} stopped`, onSuccess: onClose });
  return (
    <FormModal
      title={`Stop ${shop.name}?`}
      description="The web app pauses and computers stop sending changes. Computers can still sell, and nothing is deleted."
      saveLabel="Stop shop"
      isSaving={stop.isPending}
      error={stop.error}
      onSubmit={() => stop.mutate({ shopId: shop.id, reason })}
      onClose={onClose}
    >
      <Input
        label="Why?"
        required
        maxLength={200}
        data-autofocus
        placeholder="e.g. Not paid for 2 months"
        hint="Only our team sees this."
        value={reason}
        onChange={(e) => setReason(e.target.value)}
      />
    </FormModal>
  );
}

export function StartShop({ shop, onClose }: ShopDialogProps) {
  const start = useChange("shopStart", { done: `${shop.name} started again`, onSuccess: onClose });
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      tone="default"
      title={`Start ${shop.name} again?`}
      description="It works online again at once. Its end day doesn't change."
      confirmLabel="Start shop"
      onConfirm={() => start.mutate({ shopId: shop.id })}
      isLoading={start.isPending}
      error={start.error && errorText(start.error)}
    />
  );
}

/** A link for an owner who forgot the password. An older link stops working. */
export function PasswordLinkDialog({ shop, onClose }: ShopDialogProps) {
  const [link, setLink] = React.useState<SendLink | null>(null);
  const make = useChange("passwordLink", { onSuccess: setLink });
  if (link)
    return (
      <SendLinkModal
        link={link}
        title="Send this link to the owner"
        description="They open it and choose a new password. We never see it."
        message={(url) => `Open this link to choose a new Business Suite password for ${shop.name}: ${url}`}
        onClose={onClose}
      />
    );
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      tone="default"
      title="Make a new password link?"
      description="Check first that it is really the owner who asks. When they use the link, browsers signed in with the old password are signed out. Computers carry on."
      confirmLabel="Make link"
      onConfirm={() => make.mutate({ shopId: shop.id })}
      isLoading={make.isPending}
      error={make.error && errorText(make.error)}
    />
  );
}
