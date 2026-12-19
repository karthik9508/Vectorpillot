/**
 * VectorPilot app mark. Matches the favicon, Apple touch icon and PWA icons:
 * a full-bleed coral tile with a bold white V.
 */
export function AppIcon({ className = "" }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`relative block shrink-0 overflow-hidden ${className}`}
      style={{
        backgroundImage:
          "linear-gradient(135deg, #ff927f 0%, #ff6b57 55%, #e8432d 100%)",
        borderRadius: "23.5%",
      }}
    >
      <svg
        viewBox="0 0 64 64"
        focusable="false"
        className="block size-full"
      >
        <path
          d="M0 0h64v34C46 42 18 42 0 34Z"
          fill="#ffffff"
          fillOpacity="0.1"
        />
        <path
          d="M11 11h9.8L32 45.2 43.2 11H53L37.6 55H26.4Z"
          fill="#ffffff"
        />
      </svg>
    </span>
  );
}
