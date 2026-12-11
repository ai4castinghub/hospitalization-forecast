#!/usr/bin/env node

import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

// public csv linked in pho's user guide.
export const OUTCOMES_URL =
  "https://ws1.publichealthontario.ca/appdata/powerbi/orvt/ORVT_Outcomes_Data_2025-26_2026-27.csv";

export function validateOutcomesCsv(csv) {
  const headers = csv.replace(/^\uFEFF/, "").split(/\r?\n/, 1)[0]
    .split(",").map((header) => header.trim().replace(/^"|"$/g, ""));
  const requiredHeaders = [
    "Public health unit", "Outcome", "Respiratory season",
    "Surveillance week", "Week end date", "Number",
  ];
  const requiredOutcomes = [
    "COVID-19 hospital bed occupancy (total)",
    "Influenza hospital bed occupancy (total)",
    "RSV hospital bed occupancy (total)",
  ];
  const missing = [
    ...requiredHeaders.filter((header) => !headers.includes(header)),
    ...requiredOutcomes.filter((outcome) => !csv.includes(outcome)),
  ];
  if (missing.length) {
    throw new Error(`PHO CSV is missing expected data: ${missing.join(", ")}`);
  }
}

export async function downloadOutcomes({ fetchImpl = fetch, attempts = 3,
  wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) } = {}) {
  for (let attempt = 1; attempt <= attempts; attempt++) {
    let response;
    try {
      response = await fetchImpl(OUTCOMES_URL, {
        signal: AbortSignal.timeout(60_000),
        headers: { Accept: "text/csv" },
      });
      if (!response.ok) {
        throw new Error(`PHO public Outcomes CSV returned HTTP ${response.status}`);
      }
      const csv = await response.text();
      validateOutcomesCsv(csv);
      return csv;
    } catch (error) {
      // retry temporary failures.
      const retryable = !response || response.status === 429 || response.status >= 500;
      if (!retryable || attempt === attempts) throw error;
      console.error(`PHO CSV attempt ${attempt}/${attempts}: ${error.message}`);
      await wait(attempt * 2_000);
    }
  }
}

async function main() {
  const outputArgument = process.argv.slice(2).find((arg) => arg.startsWith("--output="));
  const outputPath = outputArgument
    ? path.resolve(outputArgument.slice("--output=".length))
    : fileURLToPath(new URL("../auxiliary-data/pho-outcomes.csv", import.meta.url));
  const csv = await downloadOutcomes();
  await mkdir(path.dirname(outputPath), { recursive: true });
  const temporaryPath = `${outputPath}.${process.pid}.tmp`;
  try {
    await writeFile(temporaryPath, csv, "utf8");
    await rename(temporaryPath, outputPath);
  } finally {
    await rm(temporaryPath, { force: true });
  }
  console.error(`Downloaded PHO public Outcomes CSV from ${OUTCOMES_URL} to ${outputPath}.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
