/** Closing voice mode goes back to the tab it was opened from; Plan unless told otherwise. */
export const closeHref = (from?: string) =>
  from === "recipes" ? "/?view=recipes" : from === "groceries" ? "/groceries?list=week" : "/";
