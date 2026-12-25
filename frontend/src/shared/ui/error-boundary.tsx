import { Component, type ReactNode } from "react";

/** Keeps a crash in one page from blanking the whole dashboard; remount with a new `key` to retry. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  render() {
    if (!this.state.error) return this.props.children;
    return <div role="alert" className="m-5 rounded-xl border border-destructive-border bg-destructive-soft p-4 text-destructive"><b>Trang này gặp lỗi.</b> {this.state.error.message} <button type="button" className="underline" onClick={() => this.setState({ error: null })}>Thử lại</button></div>;
  }
}
