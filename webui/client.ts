import type { WebUiClientBundle } from 'cortico/web/shared/client-panel.ts';
import { reasoningPanel } from './reasoning-panel.ts';
import { pricingPanel } from './pricing-panel.ts';
import { schedulePanel } from './schedule-panel.ts';
import { webToolsPanel } from './web-tools-panel.ts';

export default {
  panels: { reasoning: reasoningPanel, schedule: schedulePanel, 'official-pricing': pricingPanel, 'web-tools': webToolsPanel },
} satisfies WebUiClientBundle;
