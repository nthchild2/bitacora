import { Component, type ReactNode } from 'react';

/** Keeps a crash inside one screen from blanking the whole app: the navigation stays, and the screen says what happened. */
export class ScreenBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error) { console.error(error); }
  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div className="page">
        <h1>This screen couldn't be shown</h1>
        <section className="surface empty">Something in this screen failed. The rest of the app still works.</section>
        <p className="muted small">{error.message}</p>
      </div>
    );
  }
}
