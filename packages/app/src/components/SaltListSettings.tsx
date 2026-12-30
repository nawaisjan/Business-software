import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Pencil } from "lucide-react";
import { Button, Card, CardHeader, CardTitle, Input, Modal, SkeletonList, useToast } from "@business-suite/ui";
import type { SaltInUse } from "@business-suite/core";
import { QueryView } from "./QueryStates";
import { useFeature } from "../lib/features";
import { useErrorToast } from "../lib/use-error-toast";

/**
 * Settings → Items → Formula list (plans/research/shop-types.md, 1b): the salts the shop's medicines use. A salt
 * comes from typing it on an item, so there's nothing to add here; renaming fixes a spelling on every medicine,
 * and renaming to a name already in the list joins the two.
 */
export function SaltListCard() {
  const { t } = useTranslation(["settings", "common"]);
  const on = useFeature("trackFormula");
  const query = useQuery({ queryKey: ["salts"], queryFn: () => window.api.listSalts(), enabled: on });
  const [renaming, setRenaming] = React.useState<SaltInUse | null>(null);
  if (!on) return null;

  return (
    <Card className="flex flex-col gap-4">
      <CardHeader>
        <div>
          <CardTitle>{t("settings:salts.title")}</CardTitle>
          <p className="text-caption text-neutral-500">{t("settings:salts.hint")}</p>
        </div>
      </CardHeader>
      <QueryView query={query} compact loading={<SkeletonList rows={3} />}>
        {(salts) =>
          salts.length === 0 ? (
            <p className="py-2 text-body text-neutral-500">{t("settings:salts.empty")}</p>
          ) : (
            <div className="flex flex-col divide-y divide-neutral-100">
              {salts.map((salt) => (
                <div key={salt.name} className="flex items-center justify-between gap-3 py-2">
                  <span className="min-w-0">
                    <span className="text-body text-neutral-900">{salt.name}</span>
                    <span className="ms-2 text-caption text-neutral-500">{t("settings:salts.items", { count: salt.items })}</span>
                  </span>
                  <Button variant="ghost" size="sm" onClick={() => setRenaming(salt)}>
                    <Pencil className="h-4 w-4" aria-hidden="true" />
                    {t("settings:salts.rename")}
                  </Button>
                </div>
              ))}
            </div>
          )
        }
      </QueryView>
      <RenameSaltModal salt={renaming} onClose={() => setRenaming(null)} />
    </Card>
  );
}

function RenameSaltModal({ salt, onClose }: { salt: SaltInUse | null; onClose: () => void }) {
  const { t } = useTranslation(["settings", "common"]);
  const queryClient = useQueryClient();
  const toast = useToast();
  const showError = useErrorToast();
  const [name, setName] = React.useState("");
  React.useEffect(() => {
    if (salt) setName(salt.name);
  }, [salt]);

  const rename = useMutation({
    mutationFn: () => window.api.renameSalt({ from: salt!.name, to: name }),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: ["salts"] });
      void queryClient.invalidateQueries({ queryKey: ["items"] });
      toast.success(t("settings:salts.renamed", { count: result.items, name: result.name }));
      onClose();
    },
    onError: (e) => showError(e),
  });
  const unchanged = !name.trim() || name.trim() === salt?.name;
  const submit = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!unchanged) rename.mutate();
  };

  return (
    <Modal
      open={!!salt}
      onOpenChange={(o) => !o && onClose()}
      title={t("settings:salts.renameTitle", { name: salt?.name ?? "" })}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t("common:cancelAction")}
          </Button>
          <Button isLoading={rename.isPending} disabled={unchanged} onClick={() => submit()}>
            {t("settings:salts.rename")}
          </Button>
        </>
      }
    >
      <form className="flex flex-col gap-2" onSubmit={submit}>
        <Input
          label={t("settings:salts.newName")}
          hint={t("settings:salts.renameHint", { count: salt?.items ?? 0 })}
          required
          autoFocus
          maxLength={60}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </form>
    </Modal>
  );
}
