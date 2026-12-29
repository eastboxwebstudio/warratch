import type { PagesContext } from '../../types';
import { getChipConfig } from '../../_lib/chip';

export async function onRequestGet({ env }: PagesContext): Promise<Response> {
  const rows = await env.DB.prepare('SELECT setting_key, setting_value FROM store_settings').all<{
    setting_key: string;
    setting_value: string;
  }>();
  const settings: Record<string, string> = {};
  for (const r of rows.results) {
    settings[r.setting_key] = r.setting_value;
  }

  const shippingZones = await env.DB.prepare(
    'SELECT id, name, states, shipping_fee, free_shipping_threshold, delivery_note FROM shipping_zones WHERE is_active = 1 ORDER BY id ASC'
  ).all();

  const chip = getChipConfig(env);
  return Response.json({
    settings,
    shippingZones: shippingZones.results,
    payment: {
      provider: 'CHIP Collect',
      currency: 'MYR',
      testMode: chip.testMode,
      configured: chip.configured,
    },
  });
}
