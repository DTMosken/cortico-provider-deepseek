// Run with Cortico's resolver on a host that provides attachment fallback (see CI).
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { blobLine } from 'cortico/core/blobs.ts';
import { nullLogger } from 'cortico/core/util.ts';
import { ProviderRegistry } from 'cortico/providers/registry.ts';
import { message } from 'cortico/protocol/open-responses/context.ts';
import provider from '../index.ts';

const bytes = Buffer.from('sample image');
const ref = { handle: 'log:0123456789abcdef0123.png', mime: 'image/png', name: 'sample.png' };
const context = [message('user', 'Describe this.\n' + blobLine(ref), { blobs: [ref] })];
const request = { model: 'deepseek-flash', input: [] };
const response = {
  id: 'r1', object: 'response', model: request.model, status: 'completed', created_at: 1,
  usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 },
  output: [{ type: 'message', id: 'm1', role: 'assistant', status: 'completed',
    content: [{ type: 'output_text', text: 'ok', annotations: [] }] }],
};

for (const [webSearch, readUrl] of [[false, false], [true, false], [false, true], [true, true]]) {
  test(`attachment handling with webSearch=${webSearch} and readUrl=${readUrl}`, async t => {
    const sent = [];
    let status = 400;
    let error = 'unsupported image';
    const server = createServer(async (req, res) => {
      let text = '';
      for await (const chunk of req) text += chunk;
      const image = text.includes(bytes.toString('base64'));
      const tools = (JSON.parse(text).tools ?? []).map(tool => tool.type);
      sent.push({ image, tools });
      res.writeHead(image ? status : 200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(image ? { error: { message: error } } : response));
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise(resolve => server.close(resolve)));
    const entry = {
      kind: provider.id, baseUrl: 'http://127.0.0.1:' + server.address().port, multimodal: true,
      spec: { model: request.model, thinking: false },
      options: { webSearch: { enabled: webSearch }, readUrl: { enabled: readUrl } },
    };
    const registry = () => new ProviderRegistry(() => ({ sample: entry }), {
      stateRoot: process.cwd(), log: nullLogger(), keepThinking: () => true,
      readBlob: handle => handle === ref.handle ? bytes : null,
    }, [provider]);
    const tools = [webSearch && 'deepseek_web_search', readUrl && 'deepseek_read_url'].filter(Boolean);
    for (status of [400, 413]) {
      const endpoints = registry();
      const result = await endpoints.bind('sample').respond(request, { context });
      assert.deepEqual(result.attempts.map(attempt => attempt.status), [status, 200]);
      await endpoints.bind('sample').respond(request, { context });
      assert.deepEqual(sent.splice(0), [
        { image: true, tools }, { image: false, tools }, { image: false, tools },
      ]);
    }
    status = 400;
    error = 'maximum context length exceeded';
    await assert.rejects(registry().bind('sample').respond(request, { context }), { status: 400 });
    assert.deepEqual(sent, [{ image: true, tools }]);
  });
}
