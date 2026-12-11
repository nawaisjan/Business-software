import * as React from "react";
import { useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ErrorState } from "@business-suite/ui";

interface BoundaryProps {
  resetKey: string;
  title: string;
  description: string;
  reloadLabel: string;
  detailsLabel: string;
  children: React.ReactNode;
}

class Boundary extends React.Component<BoundaryProps, { error: Error | null }> {
  override state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  override componentDidCatch(error: Error, info: React.ErrorInfo) {
    // Error reporting (Phase 1) will hook in here; until then keep it in the dev console.
    console.error("Screen crashed:", error, info.componentStack);
  }

  override componentDidUpdate(prev: BoundaryProps) {
    // Navigating to another screen clears the crash.
    if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null });
  }

  override render() {
    if (this.state.error) {
      return (
        <ErrorState
          title={this.props.title}
          description={this.props.description}
          onRetry={() => this.setState({ error: null })}
          retryLabel={this.props.reloadLabel}
          details={this.state.error.message}
          detailsLabel={this.props.detailsLabel}
        />
      );
    }
    return this.props.children;
  }
}

/** Catches a render crash in one screen so the rest of the app (sidebar, other screens) keeps working. */
export function AppErrorBoundary({ children }: { children: React.ReactNode }) {
  const { t } = useTranslation("common");
  const location = useLocation();
  return (
    <Boundary
      resetKey={location.pathname}
      title={t("feedback.crashTitle")}
      description={t("feedback.crashDescription")}
      reloadLabel={t("feedback.reloadScreen")}
      detailsLabel={t("feedback.technicalDetails")}
    >
      {children}
    </Boundary>
  );
}
