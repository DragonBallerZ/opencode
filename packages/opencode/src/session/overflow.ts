import type { Config } from "@/config/config"
import { ConfigV1 } from "@opencode-ai/core/v1/config/config"
import { SessionV1 } from "@opencode-ai/core/v1/session"
import type { Provider } from "@/provider/provider"
import { ProviderTransform } from "@/provider/transform"
import type { MessageV2 } from "./message-v2"

const COMPACTION_BUFFER = 20_000

// Token count at which auto-compaction triggers by default. Interpreted as an absolute
// number of context tokens (values <= 1 are treated as a fraction of the model's context
// window instead). Kept aggressive so sessions compact early and often.
const DEFAULT_COMPACTION_THRESHOLD = 100_000

export function usable(input: { cfg: ConfigV1.Info; model: Provider.Model; outputTokenMax?: number }) {
  const context = input.model.limit.context
  if (context === 0) return 0

  const reserved =
    input.cfg.compaction?.reserved ??
    Math.min(COMPACTION_BUFFER, ProviderTransform.maxOutputTokens(input.model, input.outputTokenMax))
  return input.model.limit.input
    ? Math.max(0, input.model.limit.input - reserved)
    : Math.max(0, context - ProviderTransform.maxOutputTokens(input.model, input.outputTokenMax))
}

// Token count at which auto-compaction should fire. `compaction.threshold` is either an
// absolute token count (> 1, e.g. 100000) or a fraction of the context window (0 < t <= 1,
// e.g. 0.25). Compaction triggers once usage exceeds this — but never later than the safe
// `usable` budget. Separate from `usable()` so the preserve-recent budget is left untouched.
// A threshold <= 0 disables the early trigger (falls back to the usable budget).
export function triggerLimit(input: { cfg: ConfigV1.Info; model: Provider.Model; outputTokenMax?: number }) {
  const computed = usable(input)
  const threshold = input.cfg.compaction?.threshold ?? DEFAULT_COMPACTION_THRESHOLD
  if (threshold <= 0) return computed
  const limit = threshold <= 1 ? Math.floor(input.model.limit.context * threshold) : Math.floor(threshold)
  return Math.max(0, Math.min(computed, limit))
}

export function isOverflow(input: {
  cfg: ConfigV1.Info
  tokens: SessionV1.Assistant["tokens"]
  model: Provider.Model
  outputTokenMax?: number
}) {
  if (input.cfg.compaction?.auto === false) return false
  if (input.model.limit.context === 0) return false

  const count =
    input.tokens.total || input.tokens.input + input.tokens.output + input.tokens.cache.read + input.tokens.cache.write
  return count >= triggerLimit(input)
}
