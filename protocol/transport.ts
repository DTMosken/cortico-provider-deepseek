import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

export type { ResponsesProviderOptions } from 'cortico/providers/transport/responses.ts';

// Cortico resolves these imports against the running host. Hosts before the
// transport split only export this client from the built-in provider.
const directory = dirname(createRequire(import.meta.url).resolve('cortico/providers/transport/chat.ts'));
const path = existsSync(join(directory, 'responses.ts'))
  ? 'cortico/providers/transport/responses.ts'
  : 'cortico/providers/openai-responses-compat/native.ts';
export const { ResponsesProvider, ModelCatalog }: typeof import('cortico/providers/transport/responses.ts') = await import(path);
