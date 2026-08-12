const { getStore } = require("@netlify/blobs");

exports.handler = async function () {
  const store = getStore({
    name: "field-log",
    siteID: process.env.NETLIFY_SITE_ID,
    token: process.env.NETLIFY_BLOBS_TOKEN,
  });
  const data = await store.get("garmin-data", { type: "json" });

  if (!data) {
    return {
      statusCode: 503,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        error:
          "No data synced yet. Trigger sync-garmin manually once, or wait for the first scheduled run.",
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
