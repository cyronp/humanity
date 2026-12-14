import { describe, expect, it } from "vitest"
import { fullPageClip, makeNetworkTracker } from "../src/previewRules.ts"

const sent = (requestId: string, url: string, timestamp = 10) => ({
  requestId,
  timestamp,
  request: { method: "POST", url },
})

describe("network tracker", () => {
  it("reports a response with an error status, with its time", () => {
    const track = makeNetworkTracker()
    expect(track("Network.requestWillBeSent", sent("1", "http://localhost:5173/api"))).toBe(
      undefined,
    )
    expect(
      track("Network.responseReceived", {
        requestId: "1",
        timestamp: 10.25,
        response: {
          status: 500,
          statusText: "Internal Server Error",
          url: "http://localhost:5173/api",
        },
      }),
    ).toEqual({
      method: "POST",
      url: "http://localhost:5173/api",
      status: 500,
      errorText: "Internal Server Error",
      durationMs: 250,
    })
  })

  it("ignores successful responses and canceled requests", () => {
    const track = makeNetworkTracker()
    track("Network.requestWillBeSent", sent("1", "http://localhost:5173/ok"))
    expect(track("Network.responseReceived", { requestId: "1", response: { status: 200 } })).toBe(
      undefined,
    )
    track("Network.requestWillBeSent", sent("2", "http://localhost:5173/gone"))
    expect(track("Network.loadingFailed", { requestId: "2", canceled: true })).toBe(undefined)
  })

  it("reports a request that never got a response", () => {
    const track = makeNetworkTracker()
    track("Network.requestWillBeSent", sent("3", "http://localhost:4000/graphql"))
    expect(
      track("Network.loadingFailed", {
        requestId: "3",
        timestamp: 11,
        errorText: "net::ERR_CONNECTION_REFUSED",
      }),
    ).toEqual({
      method: "POST",
      url: "http://localhost:4000/graphql",
      status: null,
      errorText: "net::ERR_CONNECTION_REFUSED",
      durationMs: 1000,
    })
  })

  it("clips a full page to the height it allows", () => {
    expect(fullPageClip({ width: 1280.4, height: 20_000 }, 8_000)).toEqual({
      x: 0,
      y: 0,
      width: 1281,
      height: 8_000,
      scale: 1,
    })
  })
})
