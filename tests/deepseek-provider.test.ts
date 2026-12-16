import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import deepseekProvider from '../index.ts';
import { currentPricingBand, defaultPricingSchedule, parsePricingSchedule } from '../pricing.ts';
import type { ProviderWebUiHost } from 'cortico/providers/webui/types.ts';
import { build } from 'esbuild';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { priceUsage } from 'cortico/core/generation.ts';
import { nullLogger } from 'cortico/core/util.ts';
import { validateEntry } from 'cortico/providers/configuration.ts';
import { languageOfLocale } from 'cortico/core/language.ts';
import { EXTENSION_API_VERSIONS, parseExtensionManifest } from 'cortico/extensions/manifest.ts';
import { extensionAssetUrl } from 'cortico/extensions/manifest.ts';
import { quotePrices } from 'cortico/providers/pricebook.ts';
import { createServer } from 'node:http';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import type { LLMProviderEntry } from 'cortico/core/types.ts';
import type { Request } from 'cortico/protocol/open-responses/index.ts';
const meters = { input: 2000000, output: 1000000, total: 3000000, cachedInput: 1000000, uncachedInput: 1000000, reasoning: 0, native: {} };
const entry: LLMProviderEntry = { kind: 'deepseek', baseUrl: 'https://api.deepseek.com' };
function chargeAt(startedAt: string, model = 'deepseek-flash') {
  const at = { startedAt, requestedServiceTier: null };
  const request = { model } as Request;
  const quotes = quotePrices(entry, request, at, deepseekProvider.prices?.(entry, request, at) ?? []);
  return quotes.length ? priceUsage(meters, quotes)[0] : null;
}

function costAt(startedAt: string, model = 'deepseek-flash'): number | null {
  return chargeAt(startedAt, model)?.amount ?? null;
}
describe('DeepSeek provider module', () => {
 it.each([
  ['zh', 'DeepSeek（峰谷计价）'], ['zh-Hant', 'DeepSeek（峰谷计价）'],
  ['en', 'DeepSeek (peak/off-peak pricing)'], ['ja', 'DeepSeek (peak/off-peak pricing)'],
 ])('identifies its pricing support in %s', (locale, title) => {
  const localized = deepseekProvider.localize?.(languageOfLocale(locale)!);
  expect(localized?.title).toBe(title);
  const labels = localized?.reasoningTiers?.map(({ label }) => label) ?? [];
  for (const label of labels) expect(localized?.description).toContain(label);
 });

 it('ships every panel declared by its WebUI contribution', async () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  expect(pkg.cortico.webUiClient).toBe('dist/webui.js');
  expect(pkg.files).toEqual(expect.arrayContaining(['webui', 'dist']));
  expect(pkg.scripts['build:webui']).toBeTruthy();
  const outDir = mkdtempSync(join(tmpdir(), 'deepseek-console-test-'));
  try {
   const outfile = join(outDir, 'console.mjs');
   await build({
    entryPoints: [fileURLToPath(new URL('../webui/client.ts', import.meta.url))],
    bundle: true, format: 'esm', outfile,
   });
   const bundle = (await import(pathToFileURL(outfile).href)).default;
   const contribution = deepseekProvider.webUi!({
    language: 'en', entries: () => [], instance: () => ({ client: {} as never }), save() {},
   });
   for (const panel of contribution.panels ?? []) {
    if (!panel.builtin) expect(typeof bundle.panels[panel.id].mount).toBe('function');
   }
  } finally {
   rmSync(outDir, { recursive: true, force: true });
  }
 });

 it('declares supported reasoning choices and preserves the API default for existing entries', () => {
  expect(deepseekProvider.reasoningTiers.map(({ id, thinking, effort }) => ({ id, thinking, effort }))).toEqual([
   { id: 'none', thinking: false, effort: undefined },
   { id: 'low', thinking: true, effort: 'low' },
   { id: 'high', thinking: true, effort: 'high' },
   { id: 'max', thinking: true, effort: 'max' },
  ]);
  expect(deepseekProvider.localize?.('zh').reasoningTiers?.map(({ label }) => label)).toEqual(['关闭', '低', '高', '最大']);
  expect(deepseekProvider.localize?.('en').reasoningTiers?.map(({ label }) => label)).toEqual(['Off', 'Low', 'High', 'Max']);
  expect(deepseekProvider.localize?.(languageOfLocale('zh-Hant')!).reasoningTiers?.map(({ label }) => label)).toEqual(['关闭', '低', '高', '最大']);
  expect(deepseekProvider.localize?.(languageOfLocale('ja')!).reasoningTiers?.map(({ label }) => label)).toEqual(['Off', 'Low', 'High', 'Max']);
  const normalized = deepseekProvider.normalize?.({
   kind: 'deepseek', baseUrl: 'https://api.deepseek.com',
   spec: { model: 'deepseek-flash', thinking: true },
  });
  expect(normalized?.spec?.reasoningEffort).toBe('high');
  const legacyEfforts = [
   ['minimal', 'low'], ['medium', 'high'], ['xhigh', 'high'], ['ultra', 'max'],
  ] as const;
  for (const [reasoningEffort, expected] of legacyEfforts) {
   const legacy = deepseekProvider.normalize?.({
    kind: 'deepseek', baseUrl: 'https://api.deepseek.com',
    spec: { model: 'deepseek-flash', thinking: true, reasoningEffort },
   });
   expect(legacy?.spec?.reasoningEffort).toBe(expected);
  }
  const disabled = deepseekProvider.normalize?.({
   kind: 'deepseek', baseUrl: 'https://api.deepseek.com',
   spec: { model: 'deepseek-flash', thinking: true, reasoningEffort: 'none' },
  });
  expect(disabled?.spec).toMatchObject({ thinking: false });
  expect(disabled?.spec).not.toHaveProperty('reasoningEffort');
 });

 it('supplies its default model before Core validates a draft connection action', () => {
  const normalized = validateEntry(deepseekProvider, {
   kind: 'deepseek', baseUrl: 'https://api.deepseek.com',
   spec: { model: '', thinking: false },
  });
  expect(normalized.spec?.model).toBe('deepseek-flash');
 });

 it('declares the provider contract and DeepSeek URL', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  expect(deepseekProvider.id).toBe('deepseek');
  expect(deepseekProvider.defaultBaseUrl).toBe('https://api.deepseek.com');
  expect(parseExtensionManifest(pkg)).toMatchObject({ ok: true, manifest: { kind: 'provider', api: EXTENSION_API_VERSIONS.provider } });
  expect(pkg.files).toContain('pricing.ts');
 });
 it('uses a new immutable asset URL for the bundle that adds pricing controls', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  expect(extensionAssetUrl(pkg.name, pkg.version, 'webui.js')).not.toBe(
   extensionAssetUrl(pkg.name, '0.1.2', 'webui.js'),
  );
 });
 it('keeps protocol defaults and does not mutate the draft endpoint', () => {
  const options = { extraBody: {}, extraHeaders: {}, endpointPath: '', reasoningReplay: '',
   syntheticReasoningText: '', sendSyntheticReasoning: false, readUrl: { enabled: true } };
  expect(deepseekProvider.normalize!({ ...entry, options }).options).toEqual({
   sendSyntheticReasoning: false, readUrl: { enabled: true },
  });
  expect(options).toHaveProperty('extraBody');
 });
 it('authenticates model discovery and remembers the reported context window', async () => {
  const received: unknown[] = [];
  const server = createServer((req, res) => {
   received.push([req.url, req.headers.authorization, req.headers['x-sample']]);
   res.end(JSON.stringify({ data: [{ id: 'sample', context_length: 2048 }] }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
   const provider = deepseekProvider.create('test', {
    ...entry, baseUrl: 'http://127.0.0.1:' + (server.address() as AddressInfo).port, secret: 'key',
    options: { extraHeaders: { 'x-sample': 'yes' }, endpointPath: '/custom', readUrl: { enabled: true } },
   }, { stateDir: '', secret: () => 'sample', readBlob: () => null, keepThinking: () => false, log: nullLogger() });
   expect(provider.compatibilityKey?.()).toEqual(['/custom', 'test']);
   expect(provider.contextWindow?.('sample')).toBeUndefined();
   expect(await provider.listModels!()).toEqual([{ id: 'sample', contextWindow: 2048 }]);
   expect(received).toEqual([['/models', 'Bearer sample', 'yes']]);
   expect(provider.contextWindow?.('sample')).toBe(2048);
  } finally {
   await new Promise<void>(resolve => server.close(() => resolve()));
  }
 });
 it('uses idle rates outside weekday peaks', () => {
    expect(chargeAt('2026-09-22T04:00:00Z')?.quote.currency).toBe('CNY');
    expect(costAt('2026-09-22T04:00:00Z')).toBeCloseTo(5.02);
    expect(costAt('2026-09-22T10:00:00Z')).toBeCloseTo(5.02);
    expect(costAt('2026-09-26T02:00:00Z')).toBeCloseTo(5.02);
    expect(chargeAt('2026-09-22T04:00:00Z')?.lines.map(({ meter, perMillion, amount }) => [meter, perMillion, amount])).toEqual([
      ['cachedInput', 0.02, 0.02], ['uncachedInput', 1, 1], ['output', 4, 4],
    ]);
 });
 it('uses the configured schedule and exposes the active Shanghai pricing band', () => {
  const schedule = {
   ...defaultPricingSchedule,
   windows: [{ from: '08:00', to: '10:00' }, { from: '15:00', to: '17:00' }],
   exceptDates: ['2026-09-22'],
  };
  const configured = { ...entry, options: { deepseekPricingSchedule: JSON.stringify(schedule) } };
  const quote = deepseekProvider.prices?.(configured, {} as Request, { startedAt: '2026-09-22T01:00:00Z', requestedServiceTier: null })[0];
  expect(quote?.timeWindows?.map(({ from, to }) => [from, to])).toEqual([['08:00', '10:00'], ['15:00', '17:00']]);
  expect(quote?.timeWindows?.[0].rules).toEqual([
   { meter: 'cachedInput', perMillion: 0.04 },
   { meter: 'uncachedInput', perMillion: 2 },
   { meter: 'output', perMillion: 8 },
  ]);
  expect(currentPricingBand(schedule, new Date('2026-09-22T01:00:00Z'))).toBe('offPeak');
  expect(currentPricingBand(schedule, new Date('2026-09-23T01:00:00Z'))).toBe('peak');
  expect(currentPricingBand(schedule, new Date('2026-09-26T01:00:00Z'))).toBe('offPeak');
  expect(currentPricingBand(schedule, new Date('2026-09-23T02:00:00Z'))).toBe('offPeak');
 });
 it('uses default schedule for missing settings and rejects malformed schedules', () => {
  expect(parsePricingSchedule(undefined)).toEqual(defaultPricingSchedule);
  expect(() => parsePricingSchedule('{"windows":[]}')).toThrow();
 });
 it('exposes the plugin-owned schedule panel alongside pricing and reasoning', async () => {
  let saved: LLMProviderEntry | undefined;
  const host: ProviderWebUiHost = {
   language: 'zh', editing: true,
   entries: () => [{ name: 'main', entry }],
   instance: () => ({ client: {} as never }),
   save: (_name, next) => { saved = next; },
  };
  const contribution = deepseekProvider.webUi?.(host);
  expect(contribution?.panels?.map(({ id }) => id)).toContain('schedule');
  expect(contribution?.panels?.map(({ id }) => id)).toContain('reasoning');
  const state = await contribution?.invoke?.('schedule', 'state', [{ name: 'main' }]) as { schedule: unknown };
  expect(state.schedule).toEqual(defaultPricingSchedule);
  const updated = await contribution?.invoke?.('schedule', 'save', [{ name: 'main', schedule: { ...defaultPricingSchedule, windows: [{ from: '08:00', to: '10:00' }, { from: '15:00', to: '17:00' }] } }]) as { schedule: unknown };
  expect(saved?.options?.deepseekPricingSchedule).toContain('08:00');
  expect(updated.schedule).toMatchObject({ windows: [{ from: '08:00', to: '10:00' }, { from: '15:00', to: '17:00' }] });
 });
 it('keeps the Core quote editor beside the official price panel', async () => {
  const host: ProviderWebUiHost = {
   language: 'zh', editing: true,
   entries: () => [{ name: 'main', entry }],
   instance: () => ({ client: {} as never }),
   save: () => {},
  };
  const contribution = deepseekProvider.webUi?.(host);
  expect(contribution?.panels?.find(({ id }) => id === 'pricing')?.builtin).toBe('connection-pricing');
  expect(contribution?.panels?.find(({ id }) => id === 'official-pricing')).toMatchObject({ title: 'DeepSeek 官方价目' });
  const state = await contribution?.invoke?.('official-pricing', 'state', [{ name: 'main' }]) as { official: { rules: Array<{ meter: string; perMillion: number }> } };
  expect(await contribution?.invoke?.('official-pricing', 'instances', [])).toEqual([{ name: 'main' }]);
  expect(state.official.rules).toEqual([
   { meter: 'cachedInput', perMillion: 0.02 },
   { meter: 'uncachedInput', perMillion: 1 },
   { meter: 'output', perMillion: 4 },
  ]);
 });
 it('normalizes custom RMB quotes before pricing without changing their rates or the input entry', async () => {
  const configured: LLMProviderEntry = { ...entry, pricing: [
   { models: ['*'], currency: 'RMB', basis: 'marginal', source: 'custom', rules: [{ meter: 'output', perMillion: 9 }] },
   { models: ['*'], currency: 'USD', basis: 'equivalent', source: 'custom', rules: [{ meter: 'output', perMillion: 2 }] },
  ] };
  const normalized = validateEntry(deepseekProvider, configured);
  const at = { startedAt: '2026-09-22T04:00:00Z', requestedServiceTier: null };
  const request = { model: 'deepseek-flash' } as Request;
  const charges = priceUsage(meters, quotePrices(normalized, request, at, deepseekProvider.prices!(normalized, request, at)));
  expect(charges.map(charge => [charge.quote.currency, charge.amount])).toEqual([['CNY', 9], ['USD', 2]]);
  expect(configured.pricing?.[0].currency).toBe('RMB');
 });
  it('applies half-open windows in Shanghai time', () => {
  const cases: Array<[string, number]> = [
   ['2026-09-22T01:00:00Z',10.04],['2026-09-22T03:59:00Z',10.04],['2026-09-22T04:00:00Z',5.02],
   ['2026-09-22T06:00:00Z',10.04],['2026-09-22T09:59:00Z',10.04],['2026-09-22T10:00:00Z',5.02],
  ];
    for (const [at, expected] of cases) expect(costAt(at)).toBeCloseTo(expected);
    expect(chargeAt('2026-09-22T01:00:00Z')?.lines.map(({ meter, perMillion, amount }) => [meter, perMillion, amount])).toEqual([
      ['cachedInput', 0.04, 0.04], ['uncachedInput', 2, 2], ['output', 8, 8],
    ]);
  });
 it('excludes statutory holidays and leaves makeup weekends off-peak', () => {
  const holidays = [
   '2026-01-01','2026-01-02','2026-01-03','2026-02-15','2026-02-16','2026-02-17','2026-02-18','2026-02-19','2026-02-20','2026-02-21','2026-02-22','2026-02-23',
   '2026-04-04','2026-04-05','2026-04-06','2026-05-01','2026-05-02','2026-05-03','2026-05-04','2026-05-05',
   '2026-06-19','2026-06-20','2026-06-21','2026-09-25','2026-09-26','2026-09-27',
   '2026-10-01','2026-10-02','2026-10-03','2026-10-04','2026-10-05','2026-10-06','2026-10-07',
  ];
  for (const date of holidays) expect(costAt(date + 'T02:00:00Z')).toBeCloseTo(5.02);
  expect(costAt('2026-05-09T02:00:00Z')).toBeCloseTo(5.02);
  expect(costAt('2026-09-26T02:00:00Z')).toBeCloseTo(5.02);
  expect(costAt('2026-09-28T02:00:00Z')).toBeCloseTo(10.04);
 });
 it('does not quote Flash prices for another model', () => {
  expect(costAt('2026-09-22T01:00:00Z','deepseek-chat')).toBeNull();
 });
});
