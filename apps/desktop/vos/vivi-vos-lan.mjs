import { createSocket } from 'node:dgram';
import { networkInterfaces } from 'node:os';
import { randomUUID } from 'node:crypto';
import { isIPv4 } from 'node:net';
import { connect } from 'node:tls';

const group = '224.0.0.167';
const port = 53317;
const fingerprint = randomUUID();
const privateIP = ip => isIPv4(ip) && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.)/.test(ip);

// Announcements are hints only. Never take a URL, credentials or a trusted pin from UDP.
export function sameSubnet(nic, address) {
  if (!isIPv4(address) || !isIPv4(nic.netmask)) return false;
  const target = address.split('.');
  const local = nic.address.split('.');
  return nic.netmask.split('.').every((mask, i) => (target[i] & mask) === (local[i] & mask));
}

export function parseDevice(packet, address) {
  if (!privateIP(address) || packet.length > 4096) return;
  try {
    const d = JSON.parse(packet.toString());
    if (typeof d.alias !== 'string' || !/^vos-[a-z0-9_.:-]{1,128}$/i.test(d.alias) ||
        typeof d.fingerprint !== 'string' || !d.fingerprint || d.fingerprint.length > 256 ||
        d.fingerprint === fingerprint || d.deviceModel !== 'headless') return;
    return { device: d.alias, address };
  } catch { return; }
}

export function discover(duration = 3500) {
  return new Promise(resolve => {
    const interfaces = Object.entries(networkInterfaces())
      .filter(([name]) => !/^(docker|br-|veth|virbr|vmnet|vboxnet)/.test(name))
      .flatMap(([, list]) => list)
      .filter(nic => nic && !nic.internal && privateIP(nic.address));
    const seen = new Map();
    const socket = createSocket({type:'udp4', reuseAddr:true});
    const finish = () => {
      clearTimeout(timer);
      try { socket.close(); } catch { /* binding failed */ }
      resolve([...seen.values()]);
    };
    const timer = setTimeout(finish, duration);
    socket.on('error', finish);
    socket.on('message', (packet, source) => {
      if (!interfaces.some(nic => sameSubnet(nic, source.address))) return;
      const result = parseDevice(packet, source.address);
      if (result && seen.size < 128) seen.set(result.device + '/' + result.address, result);
    });
    socket.bind(port, () => {
      const body = Buffer.from(JSON.stringify({
        alias:'ViviAgent', version:'2.1', deviceModel:'desktop', deviceType:'desktop',
        fingerprint, port, protocol:'https', download:false, announcement:true, announce:true,
      }));
      try { socket.setMulticastTTL(1); } catch { finish(); return; }
      for (const nic of interfaces) {
        try {
          socket.addMembership(group, nic.address);
          socket.setMulticastInterface(nic.address);
          socket.send(body, port, group, () => {});
        } catch { /* An unavailable interface does not disable the others. */ }
      }
    });
  });
}

// A raw TLS handshake checks the saved certificate before any session or login is used.
function matchesPin(url, pin) {
  return new Promise(resolve => {
    const socket = connect({host:url.hostname, port:Number(url.port || 443), rejectUnauthorized:false});
    const finish = ok => { socket.destroy(); resolve(ok); };
    socket.setTimeout(3000, () => finish(false));
    socket.once('error', () => finish(false));
    socket.once('close', () => resolve(false));
    socket.once('secureConnect', () => finish(socket.getPeerCertificate().fingerprint256?.replaceAll(':','').toLowerCase() === pin));
  });
}

export async function relocation(host, devices, verify = matchesPin) {
  if (!host.pin || !host.password) return;
  const url = new URL(host.origin);
  if (!privateIP(url.hostname) || url.protocol !== 'https:') return;
  const matches = devices.filter(d => host.lanDevice ? d.device === host.lanDevice : d.address === url.hostname);
  if (!matches.length || matches.length > 8) return;
  if (host.lanDevice && matches.some(d => d.address === url.hostname)) return { unchanged:true };
  const verified = await Promise.all(matches.map(async ({device, address}) => {
    if (!privateIP(address)) return;
    const target = new URL(url);
    target.hostname = address;
    if (await verify(target, host.pin)) return { lanDevice:device, origin:target.origin };
  }));
  const valid = verified.filter(Boolean);
  if (!valid.length) return { conflict:true };
  if (valid.length === 1) return valid[0];
}

export function lanMonitor({load, commit, allowed, onMove}) {
  let pending, last = 0, devices = [];
  const conflicts = new Set();
  function candidates() {
    const unique = new Map();
    for (const item of devices) {
      if (!unique.has(item.device)) unique.set(item.device, item);
    }
    return [...unique.values()];
  }
  async function update() {
    devices = await discover();
    if (!allowed()) return [];
    const hosts = await load();
    for (const host of hosts) {
      const move = await relocation(host, devices);
      if (!allowed()) return [];
      if (move?.conflict) { conflicts.add(host.id); continue; }
      if (!move) continue;
      if (move.unchanged) { conflicts.delete(host.id); continue; }
      conflicts.delete(host.id);
      let moved;
      await commit(items => items.map(item => {
        if (item.id !== host.id || item.pin !== host.pin || item.origin !== host.origin ||
            items.some(other => other.id !== item.id && other.origin === move.origin && other.username === item.username)) return item;
        const next = {...item, ...move};
        if (next.origin !== item.origin) moved = next;
        return next;
      }));
      if (moved) await onMove(moved);
    }
    return candidates();
  }
  return {
    conflicts,
    deviceAt(origin) {
      const found = devices.filter(d => d.address === new URL(origin).hostname);
      return found.length === 1 ? found[0].device : undefined;
    },
    scan() {
      if (!allowed()) return Promise.resolve([]);
      if (pending) return pending;
      if (Date.now() - last < 5000) return Promise.resolve(candidates());
      last = Date.now();
      pending = update().finally(() => { pending = undefined; });
      return pending;
    },
  };
}
