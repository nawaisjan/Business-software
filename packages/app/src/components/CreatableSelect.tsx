import * as React from "react";
import { useTranslation } from "react-i18next";
import { Button, Input, Select, Modal } from "@business-suite/ui";
import { ipcErrorMessage } from "../lib/errors";

const NEW_OPTION_VALUE = "__new__";

/** A Select with an inline "+ Add new" option at the bottom — creates the row on the
 * fly via onCreate instead of navigating away to a separate management screen. */
export function CreatableSelect({
  label,
  value,
  onValueChange,
  options,
  onCreate,
  addNewLabel,
  promptLabel,
}: {
  label: string;
  value?: string;
  onValueChange: (value: string) => void;
  options: { value: string; label: string }[];
  onCreate: (name: string) => Promise<{ id: string }>;
  addNewLabel: string;
  promptLabel: string;
}) {
  const { t } = useTranslation(["items", "common"]);
  const [promptOpen, setPromptOpen] = React.useState(false);
  const [name, setName] = React.useState("");
  const [isCreating, setIsCreating] = React.useState(false);
  const [createError, setCreateError] = React.useState<string | null>(null);

  function handleValueChange(next: string) {
    if (next === NEW_OPTION_VALUE) {
      setPromptOpen(true);
      return;
    }
    onValueChange(next);
  }

  async function handleCreate() {
    if (!name.trim()) return;
    setIsCreating(true);
    setCreateError(null);
    try {
      const created = await onCreate(name.trim());
      onValueChange(created.id);
      setPromptOpen(false);
      setName("");
    } catch (e) {
      // Shown inline under the name field; the prompt stays open so the user can fix it.
      setCreateError(ipcErrorMessage(e));
    } finally {
      setIsCreating(false);
    }
  }

  return (
    <>
      <Select
        label={label}
        value={value}
        onValueChange={handleValueChange}
        options={[...options, { value: NEW_OPTION_VALUE, label: addNewLabel }]}
      />
      <Modal
        open={promptOpen}
        onOpenChange={(o) => {
          setPromptOpen(o);
          if (!o) setCreateError(null);
        }}
        title={addNewLabel}
        footer={
          <>
            <Button
              variant="outline"
              onClick={() => {
                setPromptOpen(false);
                setCreateError(null);
              }}
            >
              {t("common:cancel")}
            </Button>
            <Button onClick={handleCreate} isLoading={isCreating}>
              {t("common:save")}
            </Button>
          </>
        }
      >
        <Input
          label={promptLabel}
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setCreateError(null);
          }}
          error={createError ?? undefined}
          autoFocus
        />
      </Modal>
    </>
  );
}
