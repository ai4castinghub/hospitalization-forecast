import assert from "node:assert/strict";
import test from "node:test";
import { downloadOutcomes, validateOutcomesCsv } from "./download-pho-outcomes.mjs";

const csv = [
  "Public health unit,Outcome,Week start date,Week end date,Respiratory season,Surveillance week,Number",
  "Ontario,COVID-19 hospital bed occupancy (total),29NOV2026,05DEC2026,2026-27,48,204",
  "Ontario,Influenza hospital bed occupancy (total),29NOV2026,05DEC2026,2026-27,48,228",
  "Ontario,RSV hospital bed occupancy (total),29NOV2026,05DEC2026,2026-27,48,20",
].join("\r\n");

test("downloads the published CSV and accepts an optional UTF-8 BOM", async () => {
  const expected = `\uFEFF${csv}`;
  assert.equal(await downloadOutcomes({
    fetchImpl: async () => new Response(expected),
  }), csv); // fetch strips the utf-8 bom.
});

test("rejects HTML error pages and incomplete CSVs", () => {
  assert.throws(() => validateOutcomesCsv("<html>Access denied</html>"), /missing expected data/);
  assert.throws(() => validateOutcomesCsv(csv.replaceAll("Week end date", "Unknown date")), /Week end date/);
  assert.throws(() => validateOutcomesCsv(csv.replaceAll("RSV hospital bed occupancy (total)", "Other")), /RSV hospital/);
});

test("retries a temporary server failure", async () => {
  let calls = 0;
  const waits = [];
  const result = await downloadOutcomes({
    fetchImpl: async () => ++calls === 1 ? new Response("Unavailable", { status: 503 }) : new Response(csv),
    wait: async (ms) => waits.push(ms),
  });
  assert.equal(result, csv);
  assert.equal(calls, 2);
  assert.deepEqual(waits, [2000]);
});

test("stops after three network failures", async () => {
  let calls = 0;
  await assert.rejects(downloadOutcomes({
    fetchImpl: async () => { calls++; throw new Error("Connection reset"); },
    wait: async () => {},
  }), /Connection reset/);
  assert.equal(calls, 3);
});

test("reports HTTP 403 immediately without repeated access attempts", async () => {
  let calls = 0;
  await assert.rejects(downloadOutcomes({
    fetchImpl: async () => { calls++; return new Response("Forbidden", { status: 403 }); },
  }), /HTTP 403/);
  assert.equal(calls, 1);
});

test("does not retry a successful HTTP response containing invalid data", async () => {
  let calls = 0;
  await assert.rejects(downloadOutcomes({
    fetchImpl: async () => { calls++; return new Response("<html>Maintenance</html>"); },
  }), /missing expected data/);
  assert.equal(calls, 1);
});
