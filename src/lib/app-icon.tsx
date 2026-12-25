/**
 * The app's mark: Figg, a fig glancing sideways. Three flat shapes and no
 * shadows, so it sits comfortably beside other apps' icons. Drawn once here
 * so the home-screen icon and the browser-tab icon can't drift apart. The
 * iPhone app's own copy is ios/MyTable/Assets.xcassets (1024px, same shapes).
 *
 * The fig is scaled to 92% so all of it stays inside the circle Android may
 * crop a maskable icon to.
 *
 * Written for next/og (Satori): one inline SVG on a flat ground.
 */
export function AppIconArt({ size }: { size: number }) {
  return (
    <div style={{ width: size, height: size, display: "flex", background: "#6daedb" }}>
      <svg width={size} height={size} viewBox="0 0 100 100">
        <g transform="translate(4 4) scale(0.92)">
          <path
            d="M52 8C58 8 57 20 62 29C70 41 84 48 84 65C84 82 69 92 50 92C31 92 16 82 16 65C16 48 32 42 40 30C46 21 44 8 52 8Z"
            fill="#4b4e6d"
          />
          <circle cx="39" cy="60" r="9" fill="#ffffff" />
          <circle cx="35.5" cy="60" r="5" fill="#33354d" />
          <circle cx="61" cy="60" r="9" fill="#ffffff" />
          <circle cx="57.5" cy="60" r="5" fill="#33354d" />
        </g>
      </svg>
    </div>
  );
}
