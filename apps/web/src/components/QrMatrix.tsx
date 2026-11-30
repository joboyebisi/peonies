"use client";

/**
 * Deterministic visual QR matrix rendered cleanly as inline SVG for the
 * recipient-bound 6-character Claim Code handoff.
 */
export function QrMatrix({ value, size = 84 }: { value: string; size?: number }) {
  const grid = 15;
  const cells: Array<{ x: number; y: number }> = [];

  let seed = 2166136261;
  for (let i = 0; i < value.length; i++) {
    seed ^= value.charCodeAt(i);
    seed = Math.imul(seed, 16777619);
  }

  const isFinder = (x: number, y: number) =>
    (x < 4 && y < 4) || (x >= grid - 4 && y < 4) || (x < 4 && y >= grid - 4);

  for (let y = 0; y < grid; y++) {
    for (let x = 0; x < grid; x++) {
      if (isFinder(x, y)) {
        const lx = x >= grid - 4 ? x - (grid - 4) : x;
        const ly = y >= grid - 4 ? y - (grid - 4) : y;
        const border = lx === 0 || lx === 3 || ly === 0 || ly === 3;
        const center = lx >= 1 && lx <= 2 && ly >= 1 && ly <= 2;
        if (border || center) cells.push({ x, y });
      } else {
        const bit = ((seed >>> ((x * 7 + y * 13) % 24)) ^ (x * 31 + y * 17)) & 1;
        if (bit === 1) cells.push({ x, y });
      }
    }
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${grid} ${grid}`}
      aria-label={`Claim code ${value}`}
      className="rounded-lg bg-white p-1.5 ring-1 ring-slate-200"
    >
      {cells.map(({ x, y }) => (
        <rect
          key={`${x}-${y}`}
          x={x}
          y={y}
          width={0.92}
          height={0.92}
          rx={0.18}
          fill="#0E1B1E"
        />
      ))}
    </svg>
  );
}
