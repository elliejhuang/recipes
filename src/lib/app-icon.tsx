/**
 * The app's mark: a black round table seen from above, set with one empty
 * plate. Warm throughout — a soft cream ground, a table that's more espresso
 * than pure black, a plate like real porcelain — so it feels like a kitchen,
 * not a gadget. The plate is small and sits a little off centre, like a
 * single place set at a big table. Drawn once here so the home-screen icon
 * and the browser-tab icon can't drift apart. Everything is a fraction of `size`, so it holds
 * together from a 32px tab icon up to 512px.
 *
 * Written for next/og (Satori): only flexbox, absolute positioning, and
 * plain gradients and shadows.
 */
export function AppIconArt({ size }: { size: number }) {
  const s = (fraction: number) => Math.round(size * fraction * 100) / 100;
  const table = s(0.8);
  const plate = s(0.26);
  const well = s(0.175); // the plate's flat centre, inside the rim
  // Nudged down and to the right of the table's centre.
  const plateX = (table - plate) / 2 + s(0.085);
  const plateY = (table - plate) / 2 + s(0.075);

  return (
    <div
      style={{
        width: size,
        height: size,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "linear-gradient(180deg, #f8f2e9 0%, #ecdfcd 100%)",
      }}
    >
      {/* The table. */}
      <div
        style={{
          width: table,
          height: table,
          borderRadius: "50%",
          display: "flex",
          position: "relative",
          background: "radial-gradient(circle at 50% 30%, #3a2f28 0%, #1a1411 75%)",
          boxShadow: `0 ${s(0.02)}px ${s(0.05)}px rgba(60,35,15,0.28)`,
        }}
      >
        {/* The plate: white, with its rim catching the light. */}
        <div
          style={{
            position: "absolute",
            left: plateX,
            top: plateY,
            width: plate,
            height: plate,
            borderRadius: "50%",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            background: "#fffbf5",
            boxShadow: `0 ${s(0.012)}px ${s(0.03)}px rgba(20,10,0,0.5)`,
          }}
        >
          {/* The well: a faint ring where the rim drops to the flat centre. */}
          <div
            style={{
              width: well,
              height: well,
              borderRadius: "50%",
              display: "flex",
              background: "#fffbf5",
              boxShadow: `0 0 0 ${s(0.008)}px #efe4d4, inset 0 ${s(0.006)}px ${s(0.014)}px rgba(80,50,20,0.07)`,
            }}
          />
        </div>
      </div>
    </div>
  );
}
