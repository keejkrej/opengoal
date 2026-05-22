#!/usr/bin/env node
import { NodeRuntime } from "@effect/platform-node";
import { Effect } from "effect";
import { openGoalCli } from "./cli/App.js";
import { OpenGoalLive } from "./layers/OpenGoalLive.js";

openGoalCli(process.argv).pipe(Effect.provide(OpenGoalLive), NodeRuntime.runMain);
