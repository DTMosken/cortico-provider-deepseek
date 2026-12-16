import type { ConfigGroup } from 'cortico/core/config-schema.ts';
import type { LLMProviderEntry } from 'cortico/core/types.ts';
import type { Language } from 'cortico/core/language.ts';
import { REASONING_REPLAYS, SYNTHETIC_REASONING_TEXT } from 'cortico/providers/transport/responses-input.ts';
import { text } from './strings.ts';

export function protocolConfig(name: string, entry: LLMProviderEntry, language: Language): ConfigGroup[] {
  const S = text(language);
  return [{
    id: `llm.${entry.kind}.${name}.protocol`,
    owner: `provider:${entry.kind}`,
    schema: {
      type: 'object', title: name,
      properties: {
        [`providers.${name}.options.extraHeaders`]: {
          type: 'object', title: S.extraHeaders,
        },
        [`providers.${name}.options.extraBody`]: {
          type: 'object', title: S.extraBody,
        },
        [`providers.${name}.options.endpointPath`]: {
          type: 'string', title: S.endpointPath, description: S.endpointPathDescription, 'x-hot': true,
        },
        [`providers.${name}.options.reasoningReplay`]: {
          type: 'string', enum: [...REASONING_REPLAYS], title: S.reasoningReplay, description: S.reasoningReplayDescription, 'x-hot': true,
        },
        [`providers.${name}.options.sendSyntheticReasoning`]: {
          type: 'boolean', title: S.sendSyntheticReasoning, description: S.sendSyntheticReasoningDescription, 'x-hot': true,
        },
        [`providers.${name}.options.syntheticReasoningText`]: {
          type: 'string', title: S.syntheticReasoningText, description: S.syntheticReasoningTextDescription(SYNTHETIC_REASONING_TEXT), 'x-hot': true,
        },
      },
    },
  }];
}

/** Empty fields in the endpoint editor mean “use the transport default”. */
export function normalizeOptions(raw: LLMProviderEntry['options']) {
  const options = { ...raw };
  for (const key of ['endpointPath', 'reasoningReplay', 'syntheticReasoningText']) {
    if (options[key] === '') delete options[key];
  }
  for (const key of ['extraHeaders', 'extraBody']) {
    const value = options[key];
    if (value && typeof value === 'object' && !Array.isArray(value) && !Object.keys(value).length) delete options[key];
  }
  return options;
}
