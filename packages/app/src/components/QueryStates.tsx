import * as React from "react";
import { useTranslation } from "react-i18next";
import { ErrorState, Loading } from "@business-suite/ui";
import { ipcErrorMessage } from "../lib/errors";

/** The slice of a React Query result these helpers need. */
export interface QueryLike {
  error: unknown;
  isFetching: boolean;
  refetch: () => unknown;
}

/**
 * Standard "couldn't load" state for a failed query (plan §5.2): plain message, Retry that
 * refetches, technical details collapsed. Use `compact` inside cards and side panels.
 */
export function QueryErrorState({ query, compact, title }: { query: QueryLike; compact?: boolean; title?: string }) {
  const { t } = useTranslation("common");
  return (
    <ErrorState
      compact={compact}
      title={title ?? t("feedback.loadErrorTitle")}
      description={t("feedback.loadErrorDescription")}
      onRetry={() => void query.refetch()}
      retryLabel={t("tryAgain")}
      isRetrying={query.isFetching}
      details={ipcErrorMessage(query.error)}
      detailsLabel={t("feedback.technicalDetails")}
    />
  );
}

/**
 * The one branching for a query's three states: data → children(data); failed with no
 * data → QueryErrorState; otherwise → the `loading` skeleton (delayed 200 ms). A refetch
 * that fails while data is shown keeps the data. Don't render it for a disabled query
 * (it would wait forever) — show that screen's own "pick something" state instead.
 */
export function QueryView<T>({
  query,
  loading,
  compact,
  errorTitle,
  children,
}: {
  query: QueryLike & { data: T | undefined };
  loading: React.ReactNode;
  compact?: boolean;
  errorTitle?: string;
  children: (data: T) => React.ReactNode;
}) {
  if (query.data !== undefined) return <>{children(query.data)}</>;
  if (query.error) return <QueryErrorState query={query} compact={compact} title={errorTitle} />;
  return <LoadingBlock>{loading}</LoadingBlock>;
}

/** Any custom skeleton layout, with the same delay and screen-reader status. */
export function LoadingBlock({ children, className }: { children: React.ReactNode; className?: string }) {
  const { t } = useTranslation("common");
  return (
    <Loading label={t("loading")} className={className}>
      {children}
    </Loading>
  );
}
