/**
 * The app's mark: a round table seen from above, plates around its edge and
 * a shared dish in the middle — the same picture as Today's wheel. Drawn
 * once here so the home-screen icon and the browser-tab icon can't drift
 * apart. Everything is a fraction
 * of `size`, so it holds together from a 32px tab icon up to 512px.
 *
 * Written for next/og (Satori): only flexbox, absolute positioning, and
 * plain gradients and shadows.
 */

// One food colour per plate, so even a tiny icon reads as "dishes".
const FOODS = ["#e8553f", "#f3b33d", "#7cae4a", "#f08c5a", "#c4583c"];

export function AppIconArt({ size }: { size: number }) {
  const s = (fraction: number) => Math.round(size * fraction * 100) / 100;
  const table = s(0.8);
  const ring = s(0.28); // centre of the table to each plate's centre
  const plate = s(0.18);
  const food = s(0.09);
  const platter = s(0.24);

  return (
    <div
      style={{
        width: size,
        height: size,
        display: "flex",
        position: "relative",
        background: "linear-gradient(180deg, #f5f5f7 0%, #e3e3e8 100%)",
      }}
    >
      {/* The table: dark, with a soft light falling on it from above. */}
      <div
        style={{
          position: "absolute",
          left: (size - table) / 2,
          top: (size - table) / 2,
          width: table,
          height: table,
          borderRadius: "50%",
          display: "flex",
          background: "radial-gradient(circle at 50% 30%, #3a3a3c 0%, #1d1d1f 72%)",
          boxShadow: `0 ${s(0.02)}px ${s(0.05)}px rgba(0,0,0,0.22)`,
        }}
      />

      {/* The shared dish in the middle, like the wheel's centre. */}
      <div
        style={{
          position: "absolute",
          left: (size - platter) / 2,
          top: (size - platter) / 2,
          width: platter,
          height: platter,
          borderRadius: "50%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#ffffff",
          boxShadow: `inset 0 0 0 ${s(0.016)}px #ececf0, 0 ${s(0.006)}px ${s(0.018)}px rgba(0,0,0,0.35)`,
        }}
      >
        {/* Greens with a little colour on top, so it reads as food. */}
        <div
          style={{
            width: s(0.14),
            height: s(0.14),
            borderRadius: "50%",
            display: "flex",
            position: "relative",
            background: "radial-gradient(circle at 40% 35%, #9cc95f 0%, #5f9a3a 100%)",
          }}
        >
          <div
            style={{
              position: "absolute",
              left: s(0.025),
              top: s(0.03),
              width: s(0.04),
              height: s(0.04),
              borderRadius: "50%",
              display: "flex",
              background: "#e8553f",
            }}
          />
          <div
            style={{
              position: "absolute",
              right: s(0.022),
              bottom: s(0.028),
              width: s(0.035),
              height: s(0.035),
              borderRadius: "50%",
              display: "flex",
              background: "#f3b33d",
            }}
          />
        </div>
      </div>

      {FOODS.map((colour, i) => {
        // Start at the top and go round, like the wheel.
        const angle = (i / FOODS.length) * 2 * Math.PI;
        const cx = size / 2 + ring * Math.sin(angle);
        const cy = size / 2 - ring * Math.cos(angle);
        return (
          <div
            key={colour + i}
            style={{
              position: "absolute",
              left: cx - plate / 2,
              top: cy - plate / 2,
              width: plate,
              height: plate,
              borderRadius: "50%",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              background: "#ffffff",
              // The rim: a faint inner ring where the plate's well begins.
              boxShadow: `inset 0 0 0 ${s(0.014)}px #ececf0, 0 ${s(0.006)}px ${s(0.016)}px rgba(0,0,0,0.35)`,
            }}
          >
            <div
              style={{
                width: food,
                height: food,
                borderRadius: "50%",
                display: "flex",
                background: colour,
              }}
            />
          </div>
        );
      })}
    </div>
  );
}
