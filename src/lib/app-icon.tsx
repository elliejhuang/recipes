/** Each seed's centre, and the turn that points it out from the middle. */
const SEEDS = [
  [50, 41],
  [42, 47.5],
  [58, 47.5],
  [50, 51.5],
  [33.5, 53],
  [66.5, 53],
  [35, 77.5],
  [43.5, 75.5],
  [50, 81],
  [56.5, 75.5],
  [65, 77.5],
].map(([x, y]) => ({ x, y, turn: (Math.atan2(y - 64, x - 50) * 180) / Math.PI + 90 }));

/**
 * The app's mark: Figg, a fig cut open and glancing sideways. Purple skin, red
 * inside, lighter seeds, on rose. Flat shapes and no shadows, so it sits
 * comfortably beside other apps' icons. Drawn once here so the home-screen icon
 * and the browser-tab icon can't drift apart. The iPhone app's own copy is
 * ios/MyTable/Assets.xcassets (1024px, same shapes).
 *
 * The fig is scaled to 92% so all of it stays inside the circle Android may
 * crop a maskable icon to.
 *
 * Written for next/og (Satori): one inline SVG on a flat ground.
 */
export function AppIconArt({ size }: { size: number }) {
  return (
    <div style={{ width: size, height: size, display: "flex", background: "#f3a9b8" }}>
      <svg width={size} height={size} viewBox="0 0 100 100">
        <g transform="translate(4 4) scale(0.92)">
          <path
            d="M44 11C44 7.5 56 7.5 56 11C56 17 56.5 21 58 25C62 36 84 46 84 67C84 83 69 92 50 92C31 92 16 83 16 67C16 46 38 36 42 25C43.5 21 44 17 44 11Z"
            fill="#5d3b66"
          />
          <path
            d="M50 30C54 38 77 47 77 67C77 79 65 86 50 86C35 86 23 79 23 67C23 47 46 38 50 30Z"
            fill="#d8495c"
          />
          {SEEDS.map(({ x, y, turn }) => (
            <ellipse
              key={`${x} ${y}`}
              cx={x}
              cy={y}
              rx="1.4"
              ry="2.1"
              fill="#f08a93"
              transform={`rotate(${turn} ${x} ${y})`}
            />
          ))}
          <circle cx="39" cy="64" r="9" fill="#ffffff" />
          <circle cx="35.5" cy="64" r="5" fill="#2b2338" />
          <circle cx="61" cy="64" r="9" fill="#ffffff" />
          <circle cx="57.5" cy="64" r="5" fill="#2b2338" />
        </g>
      </svg>
    </div>
  );
}
