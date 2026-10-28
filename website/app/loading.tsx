export default function Loading() {
  return (
    <div className="loading-screen" role="status" aria-label="Loading">
      <div className="loading-line" aria-hidden="true" />
      <span className="sr-only">Loading</span>
    </div>
  );
}
