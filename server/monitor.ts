import { StoredDevice } from './store.js';
import { connectDevice, SshSession } from './ssh.js';

export interface MonitorSample {
  time: string;
  cpu: number | null;
  cores: (number | null)[];
  npu: number | null;
  mem: number | null;
  memUsedMb: number | null;
  memTotalMb: number | null;
  temp: number | null;
  power: number | null;
  freqs: { cpu0: number | null; cpu4: number | null; npu: number | null; gpu: number | null; ddr: number | null };
  uptimeSec: number | null;
}

const SAMPLE_CMD = [
  "echo '===CPU==='; cat /proc/stat 2>/dev/null | head -9 || true",
  "echo '===MEM==='; (grep -E '^(MemTotal|MemAvailable):' /proc/meminfo 2>/dev/null) || true",
  "echo '===NPU==='; (cat /sys/kernel/debug/rknpu/load 2>/dev/null || echo UNKNOWN)",
  "echo '===TEMP==='; for f in /sys/class/thermal/thermal_zone*/temp; do echo \"$f $(cat $f 2>/dev/null)\"; done",
  "echo '===FREQ==='",
  "echo cpu0 $(cat /sys/devices/system/cpu/cpufreq/policy0/scaling_cur_freq 2>/dev/null || echo UNKNOWN)",
  "echo cpu4 $(cat /sys/devices/system/cpu/cpufreq/policy4/scaling_cur_freq 2>/dev/null || echo UNKNOWN)",
  "echo npu $(cat /sys/class/devfreq/27700000.npu/cur_freq 2>/dev/null || echo UNKNOWN)",
  "echo gpu $(cat /sys/class/devfreq/27800000.gpu/cur_freq 2>/dev/null || echo UNKNOWN)",
  "echo ddr $(cat /sys/class/devfreq/dmc/cur_freq 2>/dev/null || echo UNKNOWN)",
  "echo '===UP==='; cat /proc/uptime 2>/dev/null || echo UNKNOWN",
].join('\n');

interface CpuTimes { total: number; idle: number }

function parseSection(out: string, name: string): string {
  let capturing = false;
  const lines: string[] = [];
  for (const line of out.split('\n')) {
    const m = line.match(/^===([A-Z]+)===$/);
    if (m) {
      capturing = m[1] === name;
      continue;
    }
    if (capturing) lines.push(line);
  }
  return lines.join('\n').trim();
}

function parseNum(s: string): number | null {
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function parseCpuSection(text: string): { overall: CpuTimes | null; cores: CpuTimes[] } {
  let overall: CpuTimes | null = null;
  const cores: CpuTimes[] = [];
  for (const line of text.split('\n')) {
    const m = line.match(/^cpu(\d*)\s+(.+)$/);
    if (!m) continue;
    const nums = m[2].trim().split(/\s+/).map(Number);
    if (nums.length < 4) continue;
    const idle = (nums[3] || 0) + (nums[4] || 0);
    const total = nums.slice(0, 8).reduce((a, b) => a + (b || 0), 0);
    if (m[1] === '') overall = { total, idle };
    else cores.push({ total, idle });
  }
  return { overall, cores };
}

function calcUsage(prev: CpuTimes | null, cur: CpuTimes | null): number | null {
  if (!prev || !cur) return null;
  const dt = cur.total - prev.total;
  const di = cur.idle - prev.idle;
  if (dt <= 0) return null;
  return Math.max(0, Math.min(100, ((dt - di) / dt) * 100));
}

interface ParsedSample {
  cpu: number | null;
  cores: (number | null)[];
  mem: number | null;
  memUsedMb: number | null;
  memTotalMb: number | null;
  npu: number | null;
  temp: number | null;
  freqs: MonitorSample['freqs'];
  uptimeSec: number | null;
  prevCpu: CpuTimes | null;
  prevCores: CpuTimes[];
}

/** 解析一次 SSH 采样输出；prevCpu/prevCores 用于计算占用率差值 */
function parseSample(
  out: string,
  prevCpu: CpuTimes | null,
  prevCores: CpuTimes[],
): ParsedSample {
  const cpuSec = parseCpuSection(parseSection(out, 'CPU'));
  const cores = cpuSec.cores.map((c, i) => calcUsage(prevCores[i] || null, c));
  const cpu = calcUsage(prevCpu, cpuSec.overall);

  const memText = parseSection(out, 'MEM');
  const mt = memText.match(/MemTotal:\s*(\d+)/);
  const ma = memText.match(/MemAvailable:\s*(\d+)/);
  const memTotalKb = mt ? Number(mt[1]) : null;
  const memAvailKb = ma ? Number(ma[1]) : null;
  const memTotalMb = memTotalKb !== null ? Math.round(memTotalKb / 1024) : null;
  const memUsedMb = memTotalKb !== null && memAvailKb !== null ? Math.round((memTotalKb - memAvailKb) / 1024) : null;
  const mem = memTotalKb && memUsedMb !== null && memTotalKb > 0 ? (memUsedMb / (memTotalKb / 1024)) * 100 : null;

  const npuText = parseSection(out, 'NPU');
  let npu: number | null = null;
  if (npuText && !/UNKNOWN/i.test(npuText)) {
    const vals = [...npuText.matchAll(/(\d+)\s*%/g)].map((m) => Number(m[1]));
    if (vals.length) npu = vals.reduce((a, b) => a + b, 0) / vals.length;
  }

  const tempText = parseSection(out, 'TEMP');
  let temp: number | null = null;
  for (const line of tempText.split('\n')) {
    const parts = line.trim().split(/\s+/);
    const raw = Number(parts[1]);
    if (!Number.isFinite(raw) || raw <= 0) continue;
    const c = raw > 1000 ? raw / 1000 : raw;
    if (c > 0 && c < 150) { temp = Math.max(temp ?? 0, c); }
  }

  const freqText = parseSection(out, 'FREQ');
  const freqOf = (key: string): number | null => {
    const m = freqText.match(new RegExp(`^${key}\\s+(\\S+)`, 'm'));
    if (!m || /UNKNOWN/i.test(m[1])) return null;
    const n = parseNum(m[1]);
    if (n === null) return null;
    return key.startsWith('cpu') ? n * 1000 : n;
  };

  const upText = parseSection(out, 'UP');
  const uptimeSec = parseNum(upText.split(/\s+/)[0]);

  return {
    cpu,
    cores,
    mem,
    memUsedMb,
    memTotalMb,
    npu,
    temp,
    freqs: { cpu0: freqOf('cpu0'), cpu4: freqOf('cpu4'), npu: freqOf('npu'), gpu: freqOf('gpu'), ddr: freqOf('ddr') },
    uptimeSec,
    prevCpu: cpuSec.overall,
    prevCores: cpuSec.cores,
  };
}

export class MonitorManager {
  private sessions = new Map<string, { timer: NodeJS.Timeout; ssh: SshSession | null; busy: boolean; prevCpu: CpuTimes | null; prevCores: CpuTimes[] }>();
  private send: (deviceId: string, sample: MonitorSample) => void;

  constructor(send: (deviceId: string, sample: MonitorSample) => void) {
    this.send = send;
  }

  subscribe(deviceId: string, getDevice: (id: string) => StoredDevice | undefined) {
    if (this.sessions.has(deviceId)) return;
    const state = { timer: null as unknown as NodeJS.Timeout, ssh: null as SshSession | null, busy: false, prevCpu: null as CpuTimes | null, prevCores: [] as CpuTimes[] };
    const tick = async () => {
      if (state.busy) return;
      state.busy = true;
      try {
        const device = getDevice(deviceId);
        if (!device) return;
        if (!state.ssh) {
          try {
            state.ssh = await connectDevice(device, 5000);
            state.prevCpu = null;
            state.prevCores = [];
          } catch {
            state.ssh = null;
            this.send(deviceId, {
              time: new Date().toISOString(), cpu: null, cores: [], npu: null, mem: null, memUsedMb: null,
              memTotalMb: null, temp: null, power: null,
              freqs: { cpu0: null, cpu4: null, npu: null, gpu: null, ddr: null }, uptimeSec: null,
            });
            return;
          }
        }
        let out = (await state.ssh.exec(SAMPLE_CMD, 4000)).stdout;
        // 首帧缺少差值基准时立即补一次短间隔采样，让 CPU 占用率在首次推送即可用
        if (!state.prevCpu) {
          await new Promise((r) => setTimeout(r, 260));
          const second = (await state.ssh.exec(SAMPLE_CMD, 4000)).stdout;
          const baseline = parseSample(out, null, []);
          const parsed = parseSample(second, baseline.prevCpu, baseline.prevCores);
          state.prevCpu = parsed.prevCpu;
          state.prevCores = parsed.prevCores;
          this.send(deviceId, {
            time: new Date().toISOString(),
            cpu: parsed.cpu,
            cores: parsed.cores,
            npu: parsed.npu,
            mem: parsed.mem,
            memUsedMb: parsed.memUsedMb,
            memTotalMb: parsed.memTotalMb,
            temp: parsed.temp,
            power: null,
            freqs: parsed.freqs,
            uptimeSec: parsed.uptimeSec,
          });
          return;
        }
        const parsed = parseSample(out, state.prevCpu, state.prevCores);
        state.prevCpu = parsed.prevCpu;
        state.prevCores = parsed.prevCores;

        this.send(deviceId, {
          time: new Date().toISOString(),
          cpu: parsed.cpu,
          cores: parsed.cores,
          npu: parsed.npu,
          mem: parsed.mem,
          memUsedMb: parsed.memUsedMb,
          memTotalMb: parsed.memTotalMb,
          temp: parsed.temp,
          power: null,
          freqs: parsed.freqs,
          uptimeSec: parsed.uptimeSec,
        });
      } catch {
        try { state.ssh?.close(); } catch {}
        state.ssh = null;
      } finally {
        state.busy = false;
      }
    };
    state.timer = setInterval(tick, 2000);
    this.sessions.set(deviceId, state);
    void tick();
  }

  unsubscribe(deviceId: string) {
    const s = this.sessions.get(deviceId);
    if (!s) return;
    clearInterval(s.timer);
    try { s.ssh?.close(); } catch {}
    this.sessions.delete(deviceId);
  }
}
