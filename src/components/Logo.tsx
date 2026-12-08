export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 256 256" aria-label="Memoraine">
      <defs><linearGradient id="lg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#3a9486" /><stop offset="1" stopColor="#276a60" /></linearGradient></defs>
      <rect width="256" height="256" rx="58" fill="url(#lg)" />
      <path d="M88 56h62l42 42v98a14 14 0 0 1-14 14H88a14 14 0 0 1-14-14V70a14 14 0 0 1 14-14z" fill="#fbfaf7" />
      <path d="M150 56v30a12 12 0 0 0 12 12h30z" fill="#bfdcd5" />
      <path d="M103 150l21 21 40-46" fill="none" stroke="#2f7f73" strokeWidth="15" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
