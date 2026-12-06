import type { MetadataRoute } from "next";

/**
 * Makes "Add to Home Screen" produce something that behaves like an app:
 * its own icon, no browser chrome, and the app's own background behind it
 * while it loads.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "My Table",
    short_name: "My Table",
    description: "What's on your table: recipes, formulas, and a wheel to pick the next meal.",
    start_url: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#ffffff",
    orientation: "portrait",
    share_target: {
      action: "/recipes/import",
      method: "GET",
      params: { title: "title", text: "text", url: "url" },
    },
    icons: [
      // The table sits inside the middle 80%, so Android can mask it round.
      { src: "/icon", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon", sizes: "512x512", type: "image/png", purpose: "maskable" },
      { src: "/apple-icon", sizes: "180x180", type: "image/png" },
    ],
  };
}
