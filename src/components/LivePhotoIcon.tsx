export function LivePhotoIcon({ className }: { className: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} role="img" aria-label="Live Photo"
      fill="none" stroke="currentColor" strokeWidth="1.8">
      <circle cx="12" cy="12" r="10.5" strokeLinecap="round" strokeDasharray="0.3 3" />
      <circle cx="12" cy="12" r="7" />
      <circle cx="12" cy="12" r="3.5" />
    </svg>
  );
}
