// Called by field-log.html on every page load. Just reads the latest
// synced data out of Netlify Blobs (written by sync-garmin.js) and
// returns it as JSON. This function itself never talks to Garmin.

const { getStore } = require("@netlify/blobs");

exports.handler = async function () {
  const store = getStore("field-log");
  const data = await store.get("garmin-data", { type: "json" });

  if (!data) {
    return {
      statusCode: 503,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        error:
          "No data synced yet. The sync-garmin function runs every 15 minutes — trigger it manually once from the Netlify Functions tab, or wait for the first scheduled run.",
      }),
    };
  }

  return {
    statusCode: 200,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
    body: JSON.stringify(data),
  };
};
