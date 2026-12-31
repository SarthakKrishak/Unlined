import { Component, type ReactNode } from 'react';

/** Keeps a mistake in one part of the screen from taking the whole app away. Leaving that part closes the page, which saves it. */
export class Guard extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error) { console.error(error); }
  render() {
    if (!this.state.error) return this.props.children;
    return <main className="home"><div className="blank" role="alert"><h2>Something went wrong here</h2><p>Your pages are still stored. Reload to go on, or open another page.</p><p><code>{String(this.state.error.message || this.state.error).slice(0, 200)}</code></p><button className="main" onClick={() => location.reload()}>Reload</button> <button className="plain" onClick={() => { location.hash = '#/'; this.setState({ error: null }); }}>All pages</button></div></main>;
  }
}
