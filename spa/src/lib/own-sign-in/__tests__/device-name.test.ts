import { expect, it } from 'vitest';
import { deviceName } from '../requests';

it('names a device the way its owner would', () => {
  const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)';
  expect(deviceName('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)')).toBe('iPhone');
  expect(deviceName(mac)).toBe('Mac');
  expect(deviceName(mac, 5)).toBe('iPad');
  expect(deviceName('Mozilla/5.0 (Linux; Android 15; Pixel 9) Mobile')).toBe('Android phone');
  expect(deviceName('Mozilla/5.0 (Linux; Android 15; Tab)')).toBe('Android tablet');
  expect(deviceName('Mozilla/5.0 (Windows NT 10.0)')).toBe('Windows PC');
  expect(deviceName(null)).toBe('Another device');
});
