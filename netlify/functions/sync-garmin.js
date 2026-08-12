// Runs automatically every 15 minutes (see netlify.toml schedule).
// Logs into Garmin Connect with credentials from environment variables,
// pulls recent activities + daily stats + sleep + heart rate, and saves
// the result into Netlify Blobs so get-garmin-data.js can serve it fast.
//
// Required environment variables (set in Netlify site settings, NOT in code):
//   GARMIN_EMAIL
//   GARMIN_PASSWORD

const { GarminConnect } = require("@gooin/garmin-connect");
const { getStore } = require("@netlify/blobs");

const DAYS_OF_ACTIVITIES = 400;
const DAYS_OF_DAILY_STATS = 60;
const BATCH_SIZE = 10;

function toDateStr(d) {
  return d.toISOString().slice(0, 10);
}

async function safeCall(fn, fallback = null) {
  try {
    return await fn();
  } catch (err) {
    console.error("Garmin call failed:", err.message);
    return fallback;
  }
}

async function runBatched(items, worker, batchSize) {
  const results = [];
  for (let i = 0; i < items.length; i += batchSize) {
    const batch = items.slice(i, i + batchSize);
    const batchResults = await Promise.all(batch.map(worker));
    results.push(...batchResults);
  }
  return results;
}

exports.handler = async function () {
  const email = process.env.GARMIN_EMAIL;
  const password = process.env.GARMIN_PASSWORD;

  if (!email || !password) {
    console.error("Missing GARMIN_EMAIL / GARMIN_PASSWORD environment variables.");
    return { statusCode: 500, body: "Missing Garmin credentials in environment." };
  }

  const GCClient = new GarminConnect({ username: email, password: password });
  await GCClient.login(email, password);

  const rawActivities = (await safeCall(() => GCClient.getActivities(0, 500), [])) || [];

  const activities = rawActivities.map((a) => ({
    id: a.activityId,
    name: a.activityName,
    type: a.activityType && a.activityType.typeKey,
    date: a.startTimeLocal,
    distance_m: a.distance,
    duration_s: a.duration,
    elevGain_m: a.elevationGain,
    avgSpeed: a.averageSpeed,
    calories: a.calories,
    avgHR: a.averageHR,
    maxHR: a.maxHR,
    avgRunCadence: a.averageRunningCadenceInStepsPerMinute,
    trainingEffect: a.aerobicTrainingEffect,
    vo2max: a.vO2MaxValue,
  }));

  const today = new Date();
  const dayList = [];
  for (let i = 0; i < DAYS_OF_DAILY_STATS; i++) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    dayList.push(d);
  }

  const perDayResults = await runBatched(
    dayList,
    async (d) => {
      const [steps, hr, sleep] = await Promise.all([
        safeCall(() => GCClient.getSteps(d)),
        safeCall(() => GCClient.getHeartRate(d)),
        safeCall(() => GCClient.getSleep(d)),
      ]);
      return { dateStr: toDateStr(d), steps, hr, sleep };
    },
    BATCH_SIZE
  );

  const dailyStats = [];
  const sleepArr = [];
  const heartRateArr = [];

  for (const { dateStr, steps, hr, sleep } of perDayResults) {
    if (steps) {
      dailyStats.push({
        date: dateStr,
        steps: steps.totalSteps ?? null,
        stepGoal: steps.stepGoal ?? null,
        distance_m: steps.totalDistance ?? null,
        calories: steps.totalKilocalories ?? null,
        activeCalories: steps.activeKilocalories ?? null,
        floorsAscended: steps.floorsAscended ?? null,
        moderateMinutes: steps.moderateIntensityMinutes ?? null,
        vigorousMinutes: steps.vigorousIntensityMinutes ?? null,
        restingHR: hr ? hr.restingHeartRate ?? null : null,
        avgStress: steps.averageStressLevel ?? null,
        sleepingSeconds: sleep ? sleep.sleepTimeSeconds ?? 0 : 0,
      });
    }

    if (hr) {
      heartRateArr.push({
        date: dateStr,
        resting: hr.restingHeartRate ?? null,
        min: hr.minHeartRate ?? null,
        max: hr.maxHeartRate ?? null,
        sevenDayAvgResting: hr.lastSevenDaysAvgRestingHeartRate ?? null,
      });
    }

    if (sleep && sleep.sleepTimeSeconds) {
      sleepArr.push({
        date: dateStr,
        sleepSeconds: sleep.sleepTimeSeconds ?? 0,
        deepSeconds: sleep.deepSleepSeconds ?? 0,
        lightSeconds: sleep.lightSleepSeconds ?? 0,
        remSeconds: sleep.remSleepSeconds ?? 0,
        awakeSeconds: sleep.awakeSleepSeconds ?? 0,
      });
    }
  }

  const hrDetail = await safeCall(() => GCClient.getHeartRate(today));
  const hrIntraday = {
    date: toDateStr(today),
    points:
      (hrDetail &&
        hrDetail.heartRateValues &&
        hrDetail.heartRateValues
          .filter((p) => Array.isArray(p) && p[1] != null)
          .map((p) => ({ t: p[0], v: p[1] }))) ||
      [],
  };

  const sleepDetailRaw = await safeCall(() => GCClient.getSleepData(today));
  const sleepDetail = sleepDetailRaw
    ? {
        date: toDateStr(today),
        startLocal: sleepDetailRaw.dailySleepDTO?.sleepStartTimestampLocal ?? null,
        endLocal: sleepDetailRaw.dailySleepDTO?.sleepEndTimestampLocal ?? null,
        stages: (sleepDetailRaw.sleepLevels || []).map((s) => ({
          startGMT: s.startGMT,
          endGMT: s.endGMT,
          level: s.activityLevel,
        })),
        hr: (sleepDetailRaw.sleepHeartRate || []).map((p) => ({
          t: p.startGMT ? new Date(p.startGMT).getTime() : null,
          v: p.value,
        })),
      }
    : { date: toDateStr(today), startLocal: null, endLocal: null, stages: [], hr: [] };

  const totalDistKm =
    activities.reduce((sum, a) => sum + (a.distance_m || 0), 0) / 1000;
  const totalHours =
    activities.reduce((sum, a) => sum + (a.duration_s || 0), 0) / 3600;
  const sleepValues = sleepArr.map((s) => s.sleepSeconds).filter(Boolean);
  const restingValues = heartRateArr.map((h) => h.resting).filter(Boolean);
  const stepsValues = dailyStats.map((d) => d.steps).filter(Boolean);
  const longestRun = activities
    .filter((a) => (a.type || "").includes("running"))
    .sort((a, b) => (b.distance_m || 0) - (a.distance_m || 0))[0];

  const summary = {
    totalDistKm: Math.round(totalDistKm * 10) / 10,
    totalHours: Math.round(totalHours * 10) / 10,
    nActivities: activities.length,
    avgSleepH: sleepValues.length
      ? Math.round((sleepValues.reduce((a, b) => a + b, 0) / sleepValues.length / 3600) * 100) / 100
      : null,
    avgRestingHR: restingValues.length
      ? Math.round((restingValues.reduce((a, b) => a + b, 0) / restingValues.length) * 10) / 10
      : null,
    avgSteps: stepsValues.length
      ? Math.round(stepsValues.reduce((a, b) => a + b, 0) / stepsValues.length)
      : null,
    longestRunKm: longestRun ? Math.round((longestRun.distance_m / 1000) * 100) / 100 : null,
    longestRunDate: longestRun ? longestRun.date.slice(0, 10) : null,
  };

  const payload = {
    summary,
    activities: activities.reverse(),
    dailyStats: dailyStats.reverse(),
    sleep: sleepArr.reverse(),
    heartRate: heartRateArr.reverse(),
    hrIntraday,
    sleepDetail,
    lastSynced: new Date().toISOString(),
  };

  const store = getStore({
    name: "field-log",
    siteID: process.env.NETLIFY_SITE_ID,
    token: process.env.NETLIFY_BLOBS_TOKEN,
  });
  await store.setJSON("garmin-data", payload);

  console.log(
    `Synced ${activities.length} activities, ${dailyStats.length} daily stat entries at ${payload.lastSynced}`
  );

  return { statusCode: 200, body: "ok" };
};
