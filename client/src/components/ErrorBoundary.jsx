import { Component } from 'react';

// If something crashes, show what went wrong (and a way out) instead of a blank white page
export default class ErrorBoundary extends Component {
  state = { error: null };
  static getDerivedStateFromError(error) { return { error }; }
  componentDidCatch(error, info) { console.error('CivicTrack error:', error, info?.componentStack); }
  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const { label = 'This page', onReset } = this.props;
    return (
      <div className="crash" role="alert">
        <h2>{label} ran into a problem</h2>
        <p>Nothing was lost on the server. You can try again or reload the page. If it keeps happening, send this message to the developer:</p>
        <pre>{String(error?.message || error)}</pre>
        <div className="actions">
          <button type="button" className="primary" onClick={() => { this.setState({ error: null }); onReset?.(); }}>Try again</button>
          <button type="button" className="ghost" onClick={() => window.location.reload()}>Reload page</button>
        </div>
      </div>
    );
  }
}
