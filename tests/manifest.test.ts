import { readFileSync } from 'node:fs';
import { join } from 'node:path';

describe('manifest.json', () => {
  test('字段合法且入口指向正确', () => {
    const raw = readFileSync(join(__dirname, '..', 'manifest.json'), 'utf8');
    const manifest = JSON.parse(raw) as Record<string, unknown>;

    expect(manifest.name).toBe('Penpot AI Designer');
    expect(manifest.version).toBe(2);

    const pluginVersion = manifest.pluginVersion;
    expect(typeof pluginVersion).toBe('string');
    expect(String(pluginVersion)).toMatch(/^\d+\.\d+\.\d+(-[\w.-]+)?$/);

    expect(manifest.code).toBe('dist/main.js');
    expect(manifest.icon).toBe('icon.svg');

    const permissions = manifest.permissions;
    expect(Array.isArray(permissions)).toBe(true);
    const perms = (permissions as unknown[]).map(String);
    expect(perms.some((p) => p.includes('content'))).toBe(true);
    expect(perms.some((p) => p.includes('library'))).toBe(true);
  });
});

