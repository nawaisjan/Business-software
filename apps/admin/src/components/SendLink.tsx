import { Check, Copy, MessageCircle } from "lucide-react";
import { Button, Modal, useCopy } from "@business-suite/ui";
import { whatsAppUrl } from "@business-suite/core/client";
import type { SendLink } from "@business-suite/api/admin";
import { formatWhen } from "../lib/format";

/** Opens WhatsApp with the message written; with a number, in that person's chat. */
export function WhatsAppButton({
  text,
  phone,
  label = "Send on WhatsApp",
}: {
  text: string;
  phone?: string | null;
  label?: string;
}) {
  return (
    <Button asChild variant="outline" size="sm">
      <a href={whatsAppUrl(text, phone)} target="_blank" rel="noopener noreferrer">
        <MessageCircle className="h-4 w-4" aria-hidden="true" />
        {label}
      </a>
    </Button>
  );
}

export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const { copied, copy } = useCopy();
  const Icon = copied ? Check : Copy;
  return (
    <Button type="button" variant="outline" size="sm" onClick={() => copy(text)}>
      <Icon className="h-4 w-4" aria-hidden="true" />
      {copied ? "Copied" : label}
    </Button>
  );
}

/** A one-time link, ready to send. It is shown only now; a new one replaces it. */
export function SendLinkModal({
  link,
  title,
  description,
  message,
  onClose,
}: {
  link: SendLink;
  title: string;
  description: string;
  /** The WhatsApp message around the link. */
  message: (url: string) => string;
  onClose: () => void;
}) {
  return (
    <Modal
      open
      onOpenChange={(open) => !open && onClose()}
      title={title}
      description={description}
      footer={<Button onClick={onClose}>Done</Button>}
    >
      <div className="flex flex-col gap-3">
        <p className="select-all break-all rounded-lg border border-neutral-200 bg-neutral-50 px-4 py-3 font-mono text-caption text-neutral-800">
          {link.url}
        </p>
        <div className="flex flex-wrap gap-2">
          <CopyButton text={link.url} label="Copy link" />
          <WhatsAppButton text={message(link.url)} phone={link.phone} />
        </div>
        <p className="text-caption text-neutral-500">Works once, until {formatWhen(link.expiresAt)}.</p>
      </div>
    </Modal>
  );
}
