import { Config, Context, Effect, Layer, Option, Redacted } from "effect";

export class OpenGoalConfig extends Context.Tag("@opengoal/OpenGoalConfig")<
  OpenGoalConfig,
  {
    readonly cwd: string;
    readonly apiKey: Option.Option<Redacted.Redacted>;
    readonly model: string;
    readonly maxCycles: number;
  }
>() {}

export const OpenGoalConfigLive = Layer.effect(
  OpenGoalConfig,
  Effect.gen(function* () {
    const apiKey = yield* Config.option(Config.redacted("CURSOR_API_KEY"));
    const model = yield* Config.withDefault(Config.string("OPENGOAL_MODEL"), "composer-2.5");
    const maxCycles = yield* Config.withDefault(Config.integer("OPENGOAL_MAX_CYCLES"), 50);
    const cwd = process.cwd();
    return { cwd, apiKey, model, maxCycles };
  }),
);
