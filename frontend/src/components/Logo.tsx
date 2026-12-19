interface LogoProps {
  className?: string;
  showWordmark?: boolean;
}

export function Logo({ className = "w-8 h-8", showWordmark = true }: LogoProps) {
  return (
    <span className="inline-flex items-center gap-2">
      <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
        <rect
          x="3"
          y="8"
          width="18"
          height="18"
          rx="4"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          opacity=".45"
        />
        <rect
          x="10"
          y="4"
          width="19"
          height="19"
          rx="4"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
        />
        <path
          d="M14 11V8.5h2.5"
          stroke="#4285F4"
          strokeWidth="2.2"
          fill="none"
          strokeLinecap="round"
        />
        <path
          d="M22.5 8.5H25V11"
          stroke="#EA4335"
          strokeWidth="2.2"
          fill="none"
          strokeLinecap="round"
        />
        <path
          d="M25 16.5V19h-2.5"
          stroke="#FBBC05"
          strokeWidth="2.2"
          fill="none"
          strokeLinecap="round"
        />
        <path
          d="M16.5 19H14v-2.5"
          stroke="#34A853"
          strokeWidth="2.2"
          fill="none"
          strokeLinecap="round"
        />
      </svg>
      {showWordmark && <span className="font-bold text-base tracking-tight">Second Opinion</span>}
    </span>
  );
}
