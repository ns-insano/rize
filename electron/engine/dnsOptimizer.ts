import { Resolver } from 'dns/promises';
import { execFile } from 'child_process';
import { promisify } from 'util';
import type { DnsProviderResult } from '../../shared/types';

const execFileAsync = promisify(execFile);

export const DNS_PROVIDERS: Omit<DnsProviderResult, 'latencyMs' | 'status'>[] = [
  {
    id: 'cloudflare',
    name: 'Cloudflare',
    primary: '1.1.1.1',
    secondary: '1.0.0.1',
    tagline: 'Lowest global lookup latency, privacy-first',
  },
  {
    id: 'google',
    name: 'Google Public DNS',
    primary: '8.8.8.8',
    secondary: '8.8.4.4',
    tagline: 'High reliability, global anycast routing',
  },
  {
    id: 'quad9',
    name: 'Quad9',
    primary: '9.9.9.9',
    secondary: '149.112.112.112',
    tagline: 'Malware-blocking security DNS',
  },
  {
    id: 'opendns',
    name: 'Cisco OpenDNS',
    primary: '208.67.222.222',
    secondary: '208.67.220.220',
    tagline: 'Fast enterprise-backed DNS routing',
  },
  {
    id: 'adguard',
    name: 'AdGuard DNS',
    primary: '94.140.14.14',
    secondary: '94.140.15.15',
    tagline: 'Blocks ads and trackers at DNS level',
  },
];

async function measureProviderMs(ip: string): Promise<number | null> {
  const resolver = new Resolver({ timeout: 2000, tries: 1 });
  resolver.setServers([ip]);

  const domains = ['example.com', 'github.com'];
  const samples: number[] = [];

  for (const domain of domains) {
    const start = performance.now();
    try {
      await resolver.resolve4(domain);
      samples.push(performance.now() - start);
    } catch {
      // ignore failed sample
    }
  }

  if (samples.length === 0) return null;
  const avg = samples.reduce((a, b) => a + b, 0) / samples.length;
  return Math.round(avg * 10) / 10;
}

export class DnsOptimizer {
  public getProviders(): DnsProviderResult[] {
    return DNS_PROVIDERS.map((p) => ({
      ...p,
      latencyMs: null,
      status: 'idle',
    }));
  }

  public async benchmarkAll(): Promise<DnsProviderResult[]> {
    const results = await Promise.all(
      DNS_PROVIDERS.map(async (provider): Promise<DnsProviderResult> => {
        const latencyMs = await measureProviderMs(provider.primary);
        return {
          ...provider,
          latencyMs,
          status: latencyMs !== null ? 'ok' : 'timeout',
        };
      })
    );

    return results.sort((a, b) => {
      if (a.latencyMs === null && b.latencyMs === null) return 0;
      if (a.latencyMs === null) return 1;
      if (b.latencyMs === null) return -1;
      return a.latencyMs - b.latencyMs;
    });
  }

  public async applyDns(primary: string, secondary: string): Promise<{ ok: boolean; message: string }> {
    if (process.platform !== 'win32') {
      return { ok: false, message: 'Automatic DNS switching is currently supported on Windows.' };
    }

    // Validate IPv4 format strictly before passing to PowerShell
    const ipv4Re = /^(\d{1,3}\.){3}\d{1,3}$/;
    if (!ipv4Re.test(primary) || !ipv4Re.test(secondary)) {
      return { ok: false, message: 'Invalid IPv4 DNS address.' };
    }

    const psScript = `
      $adapter = Get-NetAdapter | Where-Object { $_.Status -eq 'Up' -and $_.Virtual -eq $false } | Select-Object -First 1
      if (-not $adapter) { $adapter = Get-NetAdapter | Where-Object { $_.Status -eq 'Up' } | Select-Object -First 1 }
      if (-not $adapter) { throw "No active network adapter found." }
      Set-DnsClientServerAddress -InterfaceIndex $adapter.ifIndex -ServerAddresses @('${primary}','${secondary}')
      Clear-DnsClientCache
      Write-Output $adapter.Name
    `;

    try {
      const { stdout } = await execFileAsync('powershell.exe', [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        psScript,
      ]);
      const adapterName = stdout.trim() || 'active adapter';
      return {
        ok: true,
        message: `DNS switched to ${primary} / ${secondary} on "${adapterName}" and DNS cache flushed.`,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes('access') || msg.toLowerCase().includes('denied') || msg.toLowerCase().includes('permission')) {
        return {
          ok: false,
          message: 'Administrator permission required to change Windows DNS. Click "Relaunch as Admin" in Speed & Focus.',
        };
      }
      return { ok: false, message: `Could not apply DNS: ${msg.slice(0, 180)}` };
    }
  }

  public async resetDnsToAuto(): Promise<{ ok: boolean; message: string }> {
    if (process.platform !== 'win32') {
      return { ok: false, message: 'Supported on Windows only.' };
    }

    const psScript = `
      $adapter = Get-NetAdapter | Where-Object { $_.Status -eq 'Up' -and $_.Virtual -eq $false } | Select-Object -First 1
      if (-not $adapter) { $adapter = Get-NetAdapter | Where-Object { $_.Status -eq 'Up' } | Select-Object -First 1 }
      if (-not $adapter) { throw "No active network adapter found." }
      Set-DnsClientServerAddress -InterfaceIndex $adapter.ifIndex -ResetServerAddresses
      Clear-DnsClientCache
      Write-Output $adapter.Name
    `;

    try {
      const { stdout } = await execFileAsync('powershell.exe', [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        psScript,
      ]);
      const adapterName = stdout.trim() || 'active adapter';
      return {
        ok: true,
        message: `DNS restored to Automatic (DHCP) on "${adapterName}".`,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes('access') || msg.toLowerCase().includes('denied')) {
        return {
          ok: false,
          message: 'Administrator permission required to reset DNS. Click "Relaunch as Admin".',
        };
      }
      return { ok: false, message: `Could not reset DNS: ${msg.slice(0, 180)}` };
    }
  }
}
