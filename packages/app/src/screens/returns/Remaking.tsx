import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import { RemakingBanner } from "../../components/DeletedView";

/** "Bring back" on a deleted return opens the return screen with `?again=<deleted return id>`. */
export function useRemadeFromId(): string | undefined {
  const [params] = useSearchParams();
  return params.get("again") ?? undefined;
}

/** Says a deleted return is being made again; "Start empty" makes it a new return instead. */
export function RemakingReturnBanner() {
  const { t } = useTranslation("returns");
  const [params, setParams] = useSearchParams();
  if (!params.get("again")) return null;
  return (
    <RemakingBanner
      text={t("remaking")}
      onStartEmpty={() => {
        params.delete("again");
        setParams(params);
      }}
    />
  );
}
