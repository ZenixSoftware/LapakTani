const os = require('os');
const fs = require('fs');
const { execFile } = require('child_process');
const { promisify } = require('util');

const execFileAsync = promisify(execFile);

const PROBE_CACHE_TTL_MS = 4000;
const MAX_HISTORY_SAMPLES = 20;

let prevCpuSnapshot = os.cpus();
let cachedHardware = null;
let cachedHardwareAt = 0;
const metricsHistory = [];

function roundTo(num, decimals = 1) {
  const factor = 10 ** decimals;
  return Math.round(num * factor) / factor;
}

/**
 * Convert Windows thermal tenths of Kelvin (e.g., 3010 -> 27.9°C) safely.
 */
function kelvinTenthsToCelsius(rawTenths) {
  const val = Number(rawTenths);
  if (!Number.isFinite(val) || val <= 0) return null;
  const celsius = roundTo(val / 10 - 273.15, 1);
  if (celsius < -20 || celsius > 130) return null;
  return celsius;
}

function getThermalStatus(celsius) {
  if (celsius === null || celsius === undefined) return 'unavailable';
  if (celsius >= 80) return 'critical';
  if (celsius >= 65) return 'warm';
  return 'normal';
}

/**
 * Normalize WMI/CIM Windows thermal readings (single object or array) into Celsius zones.
 */
function parseWindowsThermalZones(rawData, sourceLabel = 'Windows ThermalZone') {
  const list = Array.isArray(rawData) ? rawData : (rawData ? [rawData] : []);
  const zones = [];

  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    let c = kelvinTenthsToCelsius(item.HighPrecisionTemperature);
    if (c === null && Number.isFinite(Number(item.Temperature)) && Number(item.Temperature) > 200) {
      // Some Win32_PerfFormattedData providers expose whole Kelvin in Temperature
      c = roundTo(Number(item.Temperature) - 273.15, 1);
    }
    if (c === null && item.CurrentTemperature !== undefined) {
      c = kelvinTenthsToCelsius(item.CurrentTemperature);
    }
    if (c !== null && c >= -20 && c <= 130) {
      zones.push({
        name: String(item.Name || item.InstanceName || 'Thermal Zone').trim(),
        celsius: c,
      });
    }
  }

  if (zones.length === 0) {
    return {
      available: false,
      celsius: null,
      max_celsius: null,
      zones: [],
      source: sourceLabel,
      status: 'unavailable',
      note: 'Sensor suhu tidak diekspos OS atau memerlukan hak akses administrator.',
    };
  }

  const maxC = Math.max(...zones.map((z) => z.celsius));
  const avgC = roundTo(zones.reduce((sum, z) => sum + z.celsius, 0) / zones.length, 1);

  return {
    available: true,
    celsius: avgC,
    max_celsius: maxC,
    zones,
    source: sourceLabel,
    status: getThermalStatus(maxC),
    note: null,
  };
}

function calculateCpuPercentFromSnapshots(prevCpus, currCpus) {
  if (!Array.isArray(prevCpus) || !Array.isArray(currCpus) || prevCpus.length === 0 || currCpus.length === 0) {
    return 0;
  }
  let idleDelta = 0;
  let totalDelta = 0;
  const count = Math.min(prevCpus.length, currCpus.length);

  for (let i = 0; i < count; i += 1) {
    const p = prevCpus[i]?.times || {};
    const c = currCpus[i]?.times || {};
    const pTotal = (p.user || 0) + (p.nice || 0) + (p.sys || 0) + (p.idle || 0) + (p.irq || 0);
    const cTotal = (c.user || 0) + (c.nice || 0) + (c.sys || 0) + (c.idle || 0) + (c.irq || 0);
    totalDelta += Math.max(0, cTotal - pTotal);
    idleDelta += Math.max(0, (c.idle || 0) - (p.idle || 0));
  }

  if (totalDelta <= 0) return 0;
  return roundTo(Math.min(100, Math.max(0, (1 - idleDelta / totalDelta) * 100)), 1);
}

async function probeWindowsHardware() {
  const script = [
    '$out = @{ thermal = @(); thermal_source = "none"; disks = @(); battery = $null; cpu_wmi = $null }',
    'try { $t = Get-CimInstance -ClassName Win32_PerfFormattedData_Counters_ThermalZoneInformation -ErrorAction Stop | Select-Object Name, HighPrecisionTemperature, Temperature; if ($t) { $out.thermal = @($t); $out.thermal_source = "Win32_ThermalZone" } } catch {}',
    'if (-not $out.thermal -or $out.thermal.Count -eq 0) { try { $t2 = Get-CimInstance -Namespace root/wmi -ClassName MSAcpi_ThermalZoneTemperature -ErrorAction Stop | Select-Object InstanceName, CurrentTemperature; if ($t2) { $out.thermal = @($t2); $out.thermal_source = "MSAcpi_ThermalZone" } } catch {} }',
    'try { $out.disks = @(Get-CimInstance -ClassName Win32_LogicalDisk -Filter "DriveType=3" -ErrorAction Stop | Select-Object DeviceID, Size, FreeSpace) } catch {}',
    'try { $b = Get-CimInstance -ClassName Win32_Battery -ErrorAction Stop | Select-Object -First 1 EstimatedChargeRemaining, BatteryStatus; if ($b) { $out.battery = $b } } catch {}',
    'try { $c = (Get-CimInstance -ClassName Win32_Processor -ErrorAction Stop | Measure-Object -Property LoadPercentage -Average).Average; if ($null -ne $c) { $out.cpu_wmi = [math]::Round($c, 1) } } catch {}',
    '$out | ConvertTo-Json -Depth 4 -Compress',
  ].join('; ');

  const { stdout } = await execFileAsync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', script],
    { timeout: 4500, windowsHide: true }
  );

  const parsed = JSON.parse(String(stdout || '{}').trim() || '{}');
  const thermal = parseWindowsThermalZones(parsed.thermal, parsed.thermal_source || 'Windows Thermal');

  const rawDisks = Array.isArray(parsed.disks) ? parsed.disks : (parsed.disks ? [parsed.disks] : []);
  const disks = rawDisks
    .filter((d) => d?.DeviceID && Number(d.Size) > 0)
    .map((d) => {
      const totalBytes = Number(d.Size);
      const freeBytes = Math.max(0, Number(d.FreeSpace || 0));
      const usedBytes = Math.max(0, totalBytes - freeBytes);
      return {
        mount: String(d.DeviceID),
        total_gb: roundTo(totalBytes / 1e9, 1),
        used_gb: roundTo(usedBytes / 1e9, 1),
        free_gb: roundTo(freeBytes / 1e9, 1),
        usage_percent: roundTo((usedBytes / totalBytes) * 100, 1),
      };
    });

  const battery = parsed.battery
    ? {
        present: true,
        charge_percent: Number(parsed.battery.EstimatedChargeRemaining ?? 0),
        charging: Number(parsed.battery.BatteryStatus) === 2,
      }
    : { present: false, charge_percent: null, charging: false };

  return {
    thermal,
    disks,
    battery,
    cpu_wmi_percent: typeof parsed.cpu_wmi === 'number' ? parsed.cpu_wmi : null,
  };
}

async function probeLinuxHardware() {
  const zones = [];
  try {
    const entries = await fs.promises.readdir('/sys/class/thermal');
    for (const entry of entries) {
      if (!entry.startsWith('thermal_zone')) continue;
      try {
        const tempRaw = await fs.promises.readFile(`/sys/class/thermal/${entry}/temp`, 'utf8');
        const typeRaw = await fs.promises.readFile(`/sys/class/thermal/${entry}/type`, 'utf8').catch(() => entry);
        const c = roundTo(Number(tempRaw.trim()) / 1000, 1);
        if (Number.isFinite(c) && c >= -20 && c <= 130) {
          zones.push({ name: typeRaw.trim() || entry, celsius: c });
        }
      } catch (_) {}
    }
  } catch (_) {}

  const thermal = zones.length
    ? {
        available: true,
        celsius: roundTo(zones.reduce((s, z) => s + z.celsius, 0) / zones.length, 1),
        max_celsius: Math.max(...zones.map((z) => z.celsius)),
        zones,
        source: '/sys/class/thermal',
        status: getThermalStatus(Math.max(...zones.map((z) => z.celsius))),
        note: null,
      }
    : {
        available: false,
        celsius: null,
        max_celsius: null,
        zones: [],
        source: '/sys/class/thermal',
        status: 'unavailable',
        note: 'Sensor suhu Linux tidak tersedia di container/VM ini.',
      };

  const disks = [];
  try {
    const { stdout } = await execFileAsync('df', ['-kP', '/'], { timeout: 3000 });
    const lines = String(stdout).trim().split('\n');
    if (lines.length >= 2) {
      const parts = lines[1].trim().split(/\s+/);
      const totalKb = Number(parts[1] || 0);
      const usedKb = Number(parts[2] || 0);
      const availKb = Number(parts[3] || 0);
      if (totalKb > 0) {
        disks.push({
          mount: parts[5] || '/',
          total_gb: roundTo((totalKb * 1024) / 1e9, 1),
          used_gb: roundTo((usedKb * 1024) / 1e9, 1),
          free_gb: roundTo((availKb * 1024) / 1e9, 1),
          usage_percent: roundTo((usedKb / totalKb) * 100, 1),
        });
      }
    }
  } catch (_) {}

  return {
    thermal,
    disks,
    battery: { present: false, charge_percent: null, charging: false },
    cpu_wmi_percent: null,
  };
}

async function getHardwareProbeCached() {
  if (cachedHardware && Date.now() - cachedHardwareAt < PROBE_CACHE_TTL_MS) {
    return cachedHardware;
  }
  try {
    const data = process.platform === 'win32' ? await probeWindowsHardware() : await probeLinuxHardware();
    cachedHardware = data;
    cachedHardwareAt = Date.now();
    return data;
  } catch (err) {
    return {
      thermal: {
        available: false,
        celsius: null,
        max_celsius: null,
        zones: [],
        source: process.platform,
        status: 'unavailable',
        note: `Sensor suhu gagal dibaca: ${err.message}`,
      },
      disks: [],
      battery: { present: false, charge_percent: null, charging: false },
      cpu_wmi_percent: null,
    };
  }
}

async function collectServerMetrics({ pool, redisClient } = {}) {
  const nowCpus = os.cpus();
  let cpuPercent = calculateCpuPercentFromSnapshots(prevCpuSnapshot, nowCpus);
  prevCpuSnapshot = nowCpus;

  const hardware = await getHardwareProbeCached();
  if (cpuPercent === 0 && typeof hardware.cpu_wmi_percent === 'number') {
    cpuPercent = hardware.cpu_wmi_percent;
  }

  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const usedMem = Math.max(0, totalMem - freeMem);
  const ramPercent = totalMem > 0 ? roundTo((usedMem / totalMem) * 100, 1) : 0;
  const procMem = process.memoryUsage();

  let mysqlStatus = { status: 'unknown', latency_ms: null };
  if (pool && typeof pool.getConnection === 'function') {
    const dbStart = Date.now();
    try {
      const conn = await pool.getConnection();
      await conn.ping();
      conn.release();
      mysqlStatus = { status: 'connected', latency_ms: Date.now() - dbStart };
    } catch (err) {
      mysqlStatus = { status: `error: ${err.message}`, latency_ms: null };
    }
  }

  let redisStatus = { status: 'not_configured' };
  if (redisClient) {
    try {
      if (redisClient.isOpen) {
        await redisClient.ping();
        redisStatus = { status: 'connected' };
      } else {
        redisStatus = { status: 'disconnected' };
      }
    } catch (err) {
      redisStatus = { status: `error: ${err.message}` };
    }
  }

  const timestamp = new Date().toISOString();
  metricsHistory.push({
    timestamp,
    cpu_percent: cpuPercent,
    ram_percent: ramPercent,
    temp_c: hardware.thermal?.celsius ?? null,
  });
  while (metricsHistory.length > MAX_HISTORY_SAMPLES) {
    metricsHistory.shift();
  }

  return {
    timestamp,
    host: {
      hostname: os.hostname(),
      platform: os.platform(),
      os_release: os.release(),
      arch: os.arch(),
      cpu_model: nowCpus[0]?.model ? String(nowCpus[0].model).trim() : 'Unknown CPU',
      cpu_cores: nowCpus.length,
      cpu_speed_mhz: nowCpus[0]?.speed || 0,
      node_version: process.version,
      system_uptime_sec: Math.floor(os.uptime()),
      process_uptime_sec: Math.floor(process.uptime()),
    },
    cpu: {
      usage_percent: cpuPercent,
      wmi_percent: hardware.cpu_wmi_percent,
      cores: nowCpus.length,
    },
    memory: {
      total_gb: roundTo(totalMem / 1e9, 2),
      used_gb: roundTo(usedMem / 1e9, 2),
      free_gb: roundTo(freeMem / 1e9, 2),
      usage_percent: ramPercent,
      node_rss_mb: roundTo(procMem.rss / 1e6, 1),
      node_heap_used_mb: roundTo(procMem.heapUsed / 1e6, 1),
      node_heap_total_mb: roundTo(procMem.heapTotal / 1e6, 1),
    },
    thermal: hardware.thermal,
    disks: hardware.disks,
    battery: hardware.battery,
    services: {
      mysql: mysqlStatus,
      redis: redisStatus,
    },
    history: [...metricsHistory],
  };
}

module.exports = {
  kelvinTenthsToCelsius,
  parseWindowsThermalZones,
  calculateCpuPercentFromSnapshots,
  collectServerMetrics,
};
