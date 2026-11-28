const assert = require("node:assert/strict");
const test = require("node:test");
const { calculateRoadDistance } = require("./distance");

test("calculates and caches road distance between geocoded cities", async (t) => {
  const originalFetch = global.fetch;
  const requests = [];
  global.fetch = async (input, options) => {
    const url = new URL(input);
    requests.push({ url, options });
    if (url.hostname === "nominatim.openstreetmap.org") {
      const location = url.searchParams.get("q").startsWith("Route Test Origin")
        ? { lat: "23.18", lon: "79.95" }
        : { lat: "26.91", lon: "75.79" };
      return new Response(JSON.stringify([location]), { status: 200 });
    }
    return new Response(JSON.stringify({
      code: "Ok",
      routes: [{ distance: 12345.6 }],
    }), { status: 200 });
  };
  t.after(() => {
    global.fetch = originalFetch;
  });

  const distance = await calculateRoadDistance(
    "Route Test Origin, Test State",
    "Route Test Destination, Test State",
  );
  assert.equal(distance, 12.35);
  assert.equal(requests.length, 3);
  assert.equal(requests[0].options.headers["User-Agent"].startsWith("TajTourTravels/"), true);
  assert.ok(requests[2].url.pathname.includes("/route/v1/driving/"));

  assert.equal(
    await calculateRoadDistance("Route Test Origin, Test State", "Route Test Destination, Test State"),
    12.35,
  );
  assert.equal(requests.length, 3);
});
