import { Component, type ErrorInfo, type ReactNode } from "react";

interface ErrorBoundaryProps {
  children: ReactNode;
  fallbackTitle?: string;
  fallbackHomeTo?: string;
  fallbackHomeLabel?: string;
  resetKey?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public state: ErrorBoundaryState = { hasError: false };

  public static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  public componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (this.state.hasError && this.props.resetKey !== prevProps.resetKey) {
      this.setState({ hasError: false });
    }
  }

  public componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("[ErrorBoundary]", error, info.componentStack);
  }

  private handleReset = (): void => {
    this.setState({ hasError: false });
  };

  public render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const title = this.props.fallbackTitle ?? "Something went wrong";
    const homeTo = this.props.fallbackHomeTo ?? "/";
    const homeLabel = this.props.fallbackHomeLabel ?? "Return Home";

    // Render plain native controls (<button> and <a>) so the fallback never
    // depends on React Router context or complex UI primitives that could re-throw.
    return (
      <section
        className="ic-auth-wrap"
        role="alert"
        aria-live="assertive"
        style={{ padding: "var(--space-8) var(--space-4)" }}
      >
        <div
          className="ic-card"
          style={{ maxWidth: "460px", margin: "0 auto", textAlign: "center" }}
        >
          <h1 className="ic-card-title" style={{ marginBottom: "var(--space-2)" }}>
            {title}
          </h1>
          <p className="ic-card-subtitle">
            An unexpected display error occurred. Your bag and account data remain safe.
          </p>
          <div
            style={{
              marginTop: "var(--space-5)",
              display: "flex",
              flexDirection: "column",
              gap: "var(--space-2)",
            }}
          >
            <button
              type="button"
              className="ic-btn ic-btn-primary ic-btn-full"
              onClick={this.handleReset}
            >
              Try Again
            </button>
            <a
              href={homeTo}
              className="ic-btn ic-btn-secondary ic-btn-full"
              onClick={this.handleReset}
            >
              {homeLabel}
            </a>
          </div>
        </div>
      </section>
    );
  }
}
