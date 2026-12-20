import * as React from "react";
import { Button, Modal } from "@business-suite/ui";
import { FormError } from "./Page";

/** A small form in a dialog: Enter saves, the reason shows when it can't, and it can't be closed while saving. */
export function FormModal({
  title,
  description,
  saveLabel,
  isSaving,
  error,
  onSubmit,
  onClose,
  children,
}: {
  title: string;
  description?: string;
  saveLabel: string;
  isSaving: boolean;
  error: unknown;
  onSubmit: () => void;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const formId = React.useId();
  return (
    <Modal
      open
      onOpenChange={(open) => !open && !isSaving && onClose()}
      title={title}
      description={description}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose} disabled={isSaving}>
            Cancel
          </Button>
          <Button type="submit" form={formId} isLoading={isSaving}>
            {saveLabel}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!isSaving) onSubmit();
        }}
      >
        {children}
        <FormError error={error} />
      </form>
    </Modal>
  );
}
