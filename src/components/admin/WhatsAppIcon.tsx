interface WhatsAppIconProps {
  size?: number;
  className?: string;
}

export function WhatsAppIcon({ size = 16, className }: WhatsAppIconProps) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M21 11.5a9 9 0 0 1-9 9 9 9 0 0 1-4.1-1L3 21l1.5-4.9a9 9 0 0 1-1.5-4.6 9 9 0 0 1 18 0Z" />
      <path d="M8.9 7.5c-.4 0-.9.4-1 1-.2 1.3.8 3.1 2.3 4.6 1.5 1.5 3.3 2.5 4.6 2.3.6-.1 1.2-.7 1.2-1.2l-2.4-1.5-1 1a7.4 7.4 0 0 1-2.7-2.7l1-1-1.5-2.5Z" />
    </svg>
  );
}
