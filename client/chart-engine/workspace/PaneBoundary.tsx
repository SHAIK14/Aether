"use client";

/** Keeps one chart's crash inside its own tile: the rest of the workspace stays up,
 * and the tile offers a reload. */

import { Component, type ReactNode } from "react";

export class PaneBoundary extends Component<{ children: ReactNode; label?: string }, { error: string | null }> {
  state = { error: null as string | null };

  static getDerivedStateFromError(e: unknown) {
    return { error: e instanceof Error ? e.message : String(e) };
  }

  componentDidCatch(e: unknown) {
    console.error("chart pane crashed", e);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div style={{ display: "grid", placeItems: "center", height: "100%", minHeight: 120, color: "var(--ce-muted)", fontSize: 12, gap: 8, textAlign: "center", padding: 12 }}>
        <div>
          This chart{this.props.label ? ` (${this.props.label})` : ""} hit an error and stopped.
          <div style={{ fontSize: 11, marginTop: 4 }}>{this.state.error.slice(0, 160)}</div>
        </div>
        <button type="button" onClick={() => this.setState({ error: null })} style={{ border: "1px solid var(--ce-border)", background: "transparent", color: "inherit", borderRadius: 6, padding: "4px 10px", cursor: "pointer" }}>
          Reload chart
        </button>
      </div>
    );
  }
}
