export function GoogleColorBar({ className = "h-1 w-24" }: { className?: string }) {
  return (
    <div className={`flex overflow-hidden rounded-full ${className}`} aria-hidden="true">
      <span className="flex-1 bg-google-blue" />
      <span className="flex-1 bg-google-red" />
      <span className="flex-1 bg-google-yellow" />
      <span className="flex-1 bg-google-green" />
    </div>
  );
}
