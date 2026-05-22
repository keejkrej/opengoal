import { Schema } from "effect";

export class OpenGoalError extends Schema.TaggedError<OpenGoalError>()("OpenGoalError", {
  message: Schema.String,
}) {}

export class GoalNotFoundError extends Schema.TaggedError<GoalNotFoundError>()("GoalNotFoundError", {
  goalId: Schema.String,
}) {}

export class LockError extends Schema.TaggedError<LockError>()("LockError", {
  path: Schema.String,
  reason: Schema.String,
}) {}

export class StoreError extends Schema.TaggedError<StoreError>()("StoreError", {
  path: Schema.String,
  cause: Schema.optional(Schema.String),
}) {}

export class AgentServiceError extends Schema.TaggedError<AgentServiceError>()("AgentServiceError", {
  message: Schema.String,
  retryable: Schema.optional(Schema.Boolean),
}) {}

export class ConfigError extends Schema.TaggedError<ConfigError>()("ConfigError", {
  message: Schema.String,
}) {}
