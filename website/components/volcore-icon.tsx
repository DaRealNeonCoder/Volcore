export function VolcoreIcon({ className = "h-7 w-7" }: { className?: string }) {
  return (
    <svg viewBox="0 0 1024 1024" aria-hidden="true" className={className}>
      <rect width="1024" height="1024" rx="224" fill="#15161d" stroke="rgba(255,255,255,0.14)" strokeWidth="28" />
      <path d="M212 772 L432 372 H592 L812 772 Z" fill="#e85d3a" />
      <path d="M432 372 H592 L548 452 L512 412 L476 452 Z" fill="#f0704e" />
      <circle cx="512" cy="252" r="56" fill="#f0704e" opacity="0.85" />
    </svg>
  );
}
