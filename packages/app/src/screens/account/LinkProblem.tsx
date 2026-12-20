import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { ApiHttpError } from "@business-suite/api";
import { Button } from "@business-suite/ui";
import { ipcErrorMessage } from "../../lib/errors";
import { AccountLayout } from "./AccountLayout";

/** A link from our team that can't be opened: over (ask for a new one), or the server can't be reached (try again). */
export function LinkProblem({ error, onRetry, isRetrying }: { error: unknown; onRetry: () => void; isRetrying: boolean }) {
  const { t } = useTranslation(["auth", "common"]);
  const navigate = useNavigate();
  const over = error instanceof ApiHttpError && error.status === 400;
  return (
    <AccountLayout title={t("auth:link.failedTitle")} hint={ipcErrorMessage(error)}>
      <div className="flex flex-wrap gap-2">
        {!over && (
          <Button isLoading={isRetrying} onClick={onRetry}>
            {t("common:tryAgain")}
          </Button>
        )}
        <Button variant="outline" onClick={() => navigate("/", { replace: true })}>
          {t("auth:link.openApp")}
        </Button>
      </div>
    </AccountLayout>
  );
}
