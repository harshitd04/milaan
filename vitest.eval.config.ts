import { mergeConfig } from "vitest/config";
import base from "./vitest.config.ts";

// Live accuracy test against each provider that has a key in .env. Costs well under a cent.
const config = mergeConfig(base, { test: { testTimeout: 120_000, maxConcurrency: 24 } });
config.test!.include = ["tests/*.eval.ts"];
export default config;
