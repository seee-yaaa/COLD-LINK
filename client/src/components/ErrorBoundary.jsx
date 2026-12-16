import { Component } from 'react';

export class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
    this.handleReset = this.handleReset.bind(this);
    this.handleGoHome = this.handleGoHome.bind(this);
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error, errorInfo) {
    if (import.meta.env.DEV) {
      // Log diagnostic info only in development; never render stack traces to users
      console.error('ColdLink UI ErrorBoundary caught an error:', error, errorInfo);
    }
  }

  handleReset() {
    this.setState({ hasError: false });
    if (typeof this.props.onReset === 'function') {
      this.props.onReset();
    }
  }

  handleGoHome() {
    this.setState({ hasError: false });
    window.location.assign('/');
  }

  render() {
    if (this.state.hasError) {
      return (
        <main className="auth-page" role="alert">
          <div className="auth-container">
            <div className="auth-card" style={{ textAlign: 'center' }}>
              <div className="badge badge-declined mb-2">Unexpected Error</div>
              <h1 style={{ fontSize: '1.5rem', fontWeight: 800, color: 'var(--bg-dark)' }} className="mb-1">
                Something went wrong
              </h1>
              <p className="text-sm text-muted mb-3">
                ColdLink encountered an unexpected display issue. Your saved bookings and account data remain safe.
              </p>
              <div className="flex gap-2 flex-wrap" style={{ justifyContent: 'center' }}>
                <button type="button" className="btn btn-primary" onClick={this.handleReset}>
                  Try Again
                </button>
                <button type="button" className="btn btn-outline" onClick={this.handleGoHome}>
                  Go to Home
                </button>
              </div>
            </div>
          </div>
        </main>
      );
    }

    return this.props.children;
  }
}
