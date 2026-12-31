import { describe, expect, it } from "vitest"
import { galleryAround, localImage, type PlacedImage } from "@/features/chat/imageGallery"

const REPLY = "reply"
const STRIP = "strip"

const placed = (path: string, group: string): PlacedImage => ({
  image: localImage("s-1", { _tag: "workspace", path, displayPath: path }),
  group,
})

const shown = (all: ReadonlyArray<PlacedImage>, selected: PlacedImage) => {
  const { images, index } = galleryAround(all, selected)
  return { names: images.map((image) => image.downloadName), index }
}

describe("the images shown together", () => {
  it("keep the order they were sent in and start at the one clicked", () => {
    const all = [placed("c.png", REPLY), placed("a.png", REPLY), placed("b.png", REPLY)]
    expect(shown(all, all[1]!)).toEqual({ names: ["c.png", "a.png", "b.png"], index: 1 })
  })

  it("show each image once, in the order of the place that was clicked", () => {
    const strip = [placed("b.png", STRIP), placed("a.png", STRIP), placed("only.png", STRIP)]
    const reply = [placed("a.png", REPLY), placed("b.png", REPLY)]
    const all = [...strip, ...reply]
    expect(shown(all, reply[0]!)).toEqual({ names: ["only.png", "a.png", "b.png"], index: 1 })
    expect(shown(all, strip[0]!)).toEqual({ names: ["b.png", "a.png", "only.png"], index: 0 })
  })

  it("start at the mention clicked when an image is named twice", () => {
    const all = [placed("a.png", REPLY), placed("b.png", REPLY), placed("a.png", REPLY)]
    expect(shown(all, all[2]!)).toEqual({ names: ["b.png", "a.png"], index: 1 })
  })

  it("fall back to the clicked image alone when it is not among them", () => {
    expect(shown([placed("b.png", REPLY)], placed("a.png", REPLY))).toEqual({
      names: ["a.png"],
      index: 0,
    })
  })
})

describe("an image in the thread's folder", () => {
  it("is titled by its link, else by its file name", () => {
    const source = { _tag: "workspace", path: "docs/a.png", displayPath: "docs/a.png" } as const
    expect(localImage("s-1", source, "Option A")).toMatchObject({
      alt: "Option A",
      subtitle: "docs/a.png",
      downloadName: "a.png",
    })
    expect(localImage("s-1", source).alt).toBe("a.png")
  })
})
