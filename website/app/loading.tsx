export default function Loading() {
  return (
    <div className="route-loading" role="status" aria-label="Loading page">
      <div className="loading-line" aria-hidden="true" />
      <main className="route-loading-content" aria-hidden="true">
        <span className="route-loading-mark" />
        <span className="route-loading-title" />
        <span className="route-loading-copy" />
        <span className="route-loading-card" />
      </main>
      <span className="sr-only">Loading page</span>
    </div>
  );
}
