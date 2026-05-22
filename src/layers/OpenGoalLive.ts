import { ConfigProvider, Layer } from "effect";
import { NodeContext } from "@effect/platform-node";
import * as NodeSdk from "@effect/opentelemetry/NodeSdk";
import { OpenGoalConfigLive } from "../config/OpenGoalConfig.js";
import { CriteriaServiceLive } from "../services/CriteriaService.js";
import { CursorAgentServiceLive } from "../services/CursorAgentService.js";
import { GoalLockLive } from "../services/GoalLock.js";
import { GoalPathsLive, GoalStoreLive } from "../services/GoalStore.js";
import { OrchestratorLive } from "../services/Orchestrator.js";

const ConfigLive = OpenGoalConfigLive.pipe(Layer.provide(Layer.setConfigProvider(ConfigProvider.fromEnv())));

const PathsLive = GoalPathsLive.pipe(Layer.provideMerge(ConfigLive), Layer.provideMerge(NodeContext.layer));

const StoreLive = GoalStoreLive.pipe(Layer.provideMerge(PathsLive), Layer.provideMerge(NodeContext.layer));

const LockLive = GoalLockLive.pipe(Layer.provideMerge(PathsLive), Layer.provideMerge(NodeContext.layer));

const CriteriaLive = CriteriaServiceLive.pipe(Layer.provideMerge(StoreLive), Layer.provideMerge(NodeContext.layer));

const AgentLive = CursorAgentServiceLive.pipe(Layer.provideMerge(ConfigLive), Layer.provideMerge(PathsLive));

const OrchestratorLayer = OrchestratorLive.pipe(
  Layer.provideMerge(StoreLive),
  Layer.provideMerge(PathsLive),
  Layer.provideMerge(LockLive),
  Layer.provideMerge(CriteriaLive),
  Layer.provideMerge(AgentLive),
  Layer.provideMerge(ConfigLive),
);

const TelemetryLive =
  process.env.OPENGOAL_OTEL === "1"
    ? NodeSdk.layer(() => ({
        resource: { serviceName: "opengoal", serviceVersion: "0.1.0" },
      }))
    : Layer.empty;

export const OpenGoalLive = Layer.mergeAll(
  ConfigLive,
  PathsLive,
  StoreLive,
  LockLive,
  CriteriaLive,
  AgentLive,
  OrchestratorLayer,
  NodeContext.layer,
).pipe(Layer.provideMerge(TelemetryLive));
