/** Copy for Claude takes the photos along with the words (Ellie, 2026-12-24: "make it so that the images copy along with the message"). */
import { expect, test, type Page } from "@playwright/test";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

/** Stands in for Safari's clipboard: several items per write. `write: "reject"` is a browser that takes only one. */
async function open(page: Page, write: "ok" | "reject" | "missing", writeText: "ok" | "reject-once" = "ok") {
  await page.addInitScript(({ write, writeText }) => {
    const w = window as any;
    w.__items = null;
    w.__text = null;
    let fail = writeText === "reject-once";
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (t: string) => {
          if (fail) {
            fail = false;
            throw new Error("no");
          }
          w.__text = t;
        },
        ...(write !== "missing" && {
          write: async (items: ClipboardItem[]) => {
            w.__active = navigator.userActivation.isActive;
            if (write === "reject") throw new DOMException("one item only", "NotAllowedError");
            w.__items = await Promise.all(items.map(async (i) => {
              const blob = await i.getType(i.types[0]);
              const text = i.types[0] === "text/plain" ? await blob.text() : null;
              const width = text === null ? (await createImageBitmap(blob)).width : null;
              return { types: [...i.types], text, width };
            }));
          },
        }),
      },
    });
  }, { write, writeText });
  await page.goto("/plan/import");
  await expect(page.getByRole("button", { name: "Copy for Claude" })).toBeEnabled();
}

const jpeg = (page: Page, width: number, height: number) =>
  page.evaluate(([w, h]) => {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    c.getContext("2d")!.fillRect(0, 0, w, h);
    return c.toDataURL("image/jpeg").split(",")[1];
  }, [width, height]);

async function pick(page: Page, files: { name: string; mimeType: string; buffer: Buffer }[]) {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Add photos" }).click();
  await (await chooser).setFiles(files);
  await expect(page.locator("[data-media] img")).toHaveCount(files.length);
}
const png = (name: string) => ({ name, mimeType: "image/png", buffer: PNG });
const copy = (page: Page) => page.getByRole("button", { name: "Copy for Claude" }).click();
const get = (page: Page, key: string) => page.evaluate((k) => (window as any)[k], key);

test("the words come first, then every photo as a PNG of its own, shrunk to what Claude uses", async ({ page }) => {
  await open(page, "ok");
  await pick(page, [{ name: "fridge.jpg", mimeType: "image/jpeg", buffer: Buffer.from(await jpeg(page, 3000, 2000), "base64") }, png("list.png")]);
  await copy(page);
  await expect(page.getByText("Copied with 2 photos. Paste it into Claude.")).toBeVisible();
  const items = await get(page, "__items");
  expect(items.map((i: any) => i.types)).toEqual([["text/plain"], ["image/png"], ["image/png"]]);
  expect(items[0].text).toContain("Media: 2 photos attached in this chat");
  expect(items.slice(1).map((i: any) => i.width)).toEqual([1568, 1]);
  expect(await get(page, "__active"), "still inside the tap").toBe(true);
  expect(await get(page, "__text")).toBeNull();
});

test("Copy only the words copies just the words, and goes away when the photos change", async ({ page }) => {
  await open(page, "ok");
  await pick(page, [png("a.png")]);
  await expect(page.getByRole("button", { name: "Copy only the words" })).toHaveCount(0);
  await copy(page);
  await expect(page.getByText("Copied with 1 photo. Paste it into Claude.")).toBeVisible();
  await page.getByRole("button", { name: "Copy only the words" }).click();
  await expect(page.getByText("Copied the words. Add the photos in Claude yourself.")).toBeVisible();
  expect(await get(page, "__text")).toContain("Media: 1 photo");
  await copy(page);
  await expect(page.getByRole("button", { name: "Copy only the words" })).toBeVisible();
  await page.getByRole("button", { name: "Remove a.png" }).click();
  await expect(page.getByRole("button", { name: "Copy only the words" })).toHaveCount(0);
});

for (const write of ["reject", "missing"] as const) {
  test(`a browser that can't copy photos (${write}) still copies the words and says so`, async ({ page }) => {
    await open(page, write);
    await pick(page, [png("a.png")]);
    await copy(page);
    await expect(page.getByText("Copied the words. Add the photos in Claude yourself.")).toBeVisible();
    expect(await get(page, "__text")).toContain("Media: 1 photo");
  });
}

test("a photo that can't be read doesn't lose the words", async ({ page }) => {
  await open(page, "ok");
  await pick(page, [{ name: "broken.png", mimeType: "image/png", buffer: Buffer.from("not a picture") }]);
  await copy(page);
  await expect(page.getByText("Copied the words. Add the photos in Claude yourself.")).toBeVisible();
  expect(await get(page, "__text")).toContain("Media: 1 photo");
});

test("when nothing copied, words only is offered as the way through", async ({ page }) => {
  await open(page, "reject", "reject-once");
  await pick(page, [png("a.png")]);
  await copy(page);
  await expect(page.getByText("Couldn't copy. Tap to try again.")).toBeVisible();
  await page.getByRole("button", { name: "Copy only the words" }).click();
  await expect(page.getByText("Copied the words. Add the photos in Claude yourself.")).toBeVisible();
});

test("without photos nothing changes: one string, copied as before", async ({ page }) => {
  await open(page, "ok");
  await copy(page);
  await expect(page.getByText("Copied. Paste it into Claude.")).toBeVisible();
  expect(await get(page, "__items")).toBeNull();
  expect(await get(page, "__text")).toContain("recipe-box/week@1");
  await expect(page.getByRole("button", { name: "Copy only the words" })).toHaveCount(0);
});
