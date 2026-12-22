/**
 * What happens when a model call ends (onLanguageModelCallEnd), before any of its tool calls run: what it streamed goes
 * out, its assistant message and usage are committed (a failed commit aborts the attempt, since the SDK swallows errors
 * thrown here), its cost counts toward the agent's budget, and a call the SDK couldn't parse is recorded with its
 * error so the transcript is whole.
 */
import type { LanguageModelV4StreamPart } from "@ai-sdk/provider";
import { commitAssistantMessage, costOf, finishToolCall, type ModelUsage, startToolCall } from "@opendash/core";
import { type LanguageModel, type LanguageModelCallEndEvent, wrapLanguageModel } from "ai";
import type { Route } from "../providers/build";
import type { AttemptScope } from "./attempt";
import type { ResolvedModel } from "./model";
import type { RunDeltas } from "./stream";
import { fingerprinted } from "./thinking";
import { CUT_SHORT } from "./tool-runner";
import { tagged } from "./transcript";
import { CHARS_PER_TOKEN } from "./window";

type ContentPart = LanguageModelCallEndEvent["content"][number];

/**
 * The call's content parts as the assistant message the model will see next time, signatures included, each tagged
 * with the route it came by (transcript.ts): its reasoning goes back only that way.
 */
function assistantContent(parts: readonly ContentPart[], route: Route) {
  const out: Record<string, unknown>[] = [];
  for (const p of parts) {
    const metadata = "providerMetadata" in p && p.providerMetadata ? p.providerMetadata : undefined;
    const providerOptions =
      metadata || p.type === "reasoning" ? { providerOptions: tagged(metadata as Record<string, unknown>, route) } : {};
    if (p.type === "text" && p.text) out.push({ type: "text", text: p.text, ...providerOptions });
    else if (p.type === "reasoning") out.push({ type: "reasoning", text: p.text, ...providerOptions });
    else if (p.type === "tool-call") {
      out.push({
        type: "tool-call",
        toolCallId: p.toolCallId,
        toolName: p.toolName,
        // What couldn't be read as an object is sent as an empty one, as the SDK does within the pass.
        input: p.invalid && typeof p.input !== "object" ? {} : (p.input ?? {}),
        ...providerOptions,
      });
    }
  }
  return out;
}

/** Less than this lost from the cache is noise (a provider's block rounding), not a miss. */
const MISS_TOKENS = 1024;
/** How long a provider keeps a cached prefix without use (Anthropic's default): past it, a miss is the wait's. */
const CACHE_TTL_MS = 5 * 60_000;

/**
 * Whether this call read back less from the cache than the call before it left there, and why:
 * a fold since (its prefix changed), a wait past the cache's life, or neither ("unexplained": a prefix that should have
 * held and didn't). Within an attempt only; it remembers this call's for the next.
 */
export function cacheMissOf(
  scope: Pick<AttemptScope, "lastCache" | "prefixBroke" | "log" | "run">,
  ev: { usage: { inputTokenDetails?: { cacheReadTokens?: number; cacheWriteTokens?: number } } },
  now = Date.now(),
): { lostTokens: number; cause: "folded" | "idle" | "unexplained" } | null {
  const read = ev.usage.inputTokenDetails?.cacheReadTokens ?? 0;
  const written = ev.usage.inputTokenDetails?.cacheWriteTokens ?? 0;
  const before = scope.lastCache;
  scope.lastCache = { tokens: read + written, at: now };
  if (!before || before.tokens - read <= MISS_TOKENS) return null;
  const cause = scope.prefixBroke ?? (now - before.at > CACHE_TTL_MS ? "idle" : "unexplained");
  const miss = { lostTokens: before.tokens - read, cause } as const;
  scope.log("cache miss", { runId: scope.run.id, ...miss });
  return miss;
}

/**
 * The model, with what each call writes counted as it arrives: what we read of the stream comes later, and a call can
 * end or break before it does.
 */
export function counted(scope: AttemptScope, model: LanguageModel): LanguageModel {
  if (typeof model === "string") return model;
  return wrapLanguageModel({
    model,
    middleware: {
      specificationVersion: "v4",
      wrapStream: async ({ doStream }) => {
        scope.written = 0;
        const { stream, ...rest } = await doStream();
        const count = new TransformStream<LanguageModelV4StreamPart, LanguageModelV4StreamPart>({
          transform(part, controller) {
            if (part.type === "text-delta" || part.type === "reasoning-delta" || part.type === "tool-input-delta") {
              scope.written += part.delta.length;
            }
            controller.enqueue(part);
          },
        });
        return { stream: stream.pipeThrough(count), ...rest };
      },
    },
  });
}

/** English text and code, in characters a token: what a cut call's size is read as. */
const CUT_CHARS_PER_TOKEN = 4;

/**
 * A call whose usage never arrived, though the provider bills it: what it sent, the part the last call left in the
 * cache read back, and what it had written.
 */
function estimate(scope: AttemptScope, written: number) {
  const sent = Math.round((scope.sent * CHARS_PER_TOKEN) / CUT_CHARS_PER_TOKEN);
  const read = Math.min(scope.lastCache?.tokens ?? 0, sent);
  return {
    inputTokens: sent,
    noCacheTokens: 0,
    cachedInputTokens: read,
    cacheWriteTokens: sent - read,
    outputTokens: Math.ceil(written / CUT_CHARS_PER_TOKEN),
    estimated: true,
  };
}

/** What a call cost, for an agent's dollar budget (priced models; another's calls count nothing). */
const spent = (model: string, u: ModelUsage): number =>
  costOf(model, {
    noCacheTokens:
      u.noCacheTokens ?? Math.max(0, (u.inputTokens ?? 0) - (u.cachedInputTokens ?? 0) - (u.cacheWriteTokens ?? 0)),
    cacheReadTokens: u.cachedInputTokens ?? 0,
    cacheWriteTokens: u.cacheWriteTokens ?? 0,
    outputTokens: u.outputTokens ?? 0,
  }) ?? 0;

/**
 * A call cut while the model was still writing: its cost is estimated and it counts like any other, toward the run's
 * steps too. Never stops the run from ending.
 */
export async function commitCutCall(scope: AttemptScope, resolved: ResolvedModel): Promise<void> {
  const usage = estimate(scope, scope.written);
  scope.written = 0;
  scope.steps += 1;
  try {
    await commitAssistantMessage(scope.deps, scope.run, {
      content: [],
      text: "",
      reasoning: "",
      usage,
      finishReason: "cut",
      provider: resolved.provider,
      keySource: resolved.keySource,
    });
    scope.state.costUsd += spent(scope.run.model, usage);
  } catch (error) {
    scope.log("a cut call's cost wasn't recorded", { runId: scope.run.id, error: (error as Error)?.name ?? "error" });
  }
}

export function onCallEnd(scope: AttemptScope, resolved: ResolvedModel, deltas: RunDeltas | null) {
  const { deps, run, state } = scope;
  const commit = async (ev: LanguageModelCallEndEvent) => {
    try {
      // Ended from here on, whatever stops the run while it's saved: it's never estimated as cut as well.
      const written = scope.written;
      scope.written = 0;
      scope.steps += 1;
      // What this call streamed goes out before its message is committed; its tail is dropped.
      await deltas?.endCall();
      const text = ev.content.flatMap((p) => (p.type === "text" ? [p.text] : [])).join("");
      // A stream that broke off can end like a whole one, and says nothing of what it used.
      const unsaid = ev.usage.inputTokens === undefined && ev.usage.outputTokens === undefined;
      const miss = unsaid ? null : cacheMissOf(scope, ev);
      const usage: ModelUsage = unsaid
        ? estimate(scope, written)
        : {
            inputTokens: ev.usage.inputTokens ?? 0,
            outputTokens: ev.usage.outputTokens ?? 0,
            reasoningTokens: ev.usage.outputTokenDetails?.reasoningTokens ?? 0,
            cachedInputTokens: ev.usage.inputTokenDetails?.cacheReadTokens ?? 0,
            cacheWriteTokens: ev.usage.inputTokenDetails?.cacheWriteTokens ?? 0,
            ...(ev.usage.inputTokenDetails?.noCacheTokens !== undefined
              ? { noCacheTokens: ev.usage.inputTokenDetails.noCacheTokens }
              : {}),
            ...(miss ? { cacheMiss: miss } : {}),
          };
      const reasoning = ev.content.flatMap((p) => (p.type === "reasoning" ? [p.text] : [])).join("\n");
      const messageId = await commitAssistantMessage(deps, run, {
        // Its thinking, with what it came after: it's sent again only while that reads the same.
        content: fingerprinted(assistantContent(ev.content, resolved.route), scope.sentAt),
        text,
        reasoning,
        usage,
        finishReason: ev.finishReason,
        provider: resolved.provider,
        keySource: resolved.keySource,
      });
      state.costUsd += spent(run.model, usage);
      const calls = ev.content.filter((p) => p.type === "tool-call");
      // A response cut off at its output limit: its calls' input may be cut short and still parse, so none runs.
      if (ev.finishReason === "length" && calls.length) {
        for (const p of calls) scope.cut.add(p.toolCallId);
        scope.cutShort = true;
      }
      scope.malformed = calls.length && calls.every((p) => p.invalid) ? scope.malformed + 1 : 0;
      for (const p of ev.content) {
        if (p.type !== "tool-call" || !messageId) continue;
        scope.committed.set(p.toolCallId, messageId);
        // A call that never reaches execute (the SDK couldn't parse it, or its response was cut off at its output
        // limit, which the SDK doesn't run) is recorded with why, so the transcript is whole. A cut-off call is told
        // so even when its input no longer parses: being cut off is why.
        const cutShort = scope.cut.has(p.toolCallId);
        if (p.invalid || cutShort) {
          const message = cutShort
            ? CUT_SHORT
            : `The input for ${p.toolName} didn't match its schema: ${String(p.error ?? "invalid input")}`;
          await startToolCall(deps, run, {
            callId: p.toolCallId,
            tool: p.toolName,
            effect: scope.prepared.tools.find((t) => t.name === p.toolName)?.effect ?? "read",
            args: p.input ?? {},
            messageId,
          });
          await finishToolCall(deps, run, {
            callId: p.toolCallId,
            tool: p.toolName,
            outcome: { ok: false, error: message },
          });
          scope.recorded.set(p.toolCallId, message);
        }
      }
    } catch (error) {
      // The SDK swallows errors thrown here; aborting is what stops the loop.
      scope.ctl.abort(error);
      throw error;
    }
  };
  // Waited for like a tool still running, when the stream ends first (an abort): then the run ends.
  return (ev: LanguageModelCallEndEvent): Promise<void> => {
    const saving = commit(ev);
    scope.inflight.add(saving);
    const done = () => scope.inflight.delete(saving);
    saving.then(done, done);
    return saving;
  };
}
