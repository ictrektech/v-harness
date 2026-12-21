import { createHash } from 'node:crypto';
import { request } from 'node:http';

export function port(value, fallback) {
  if (value == null || value === '') return fallback;
  if (!/^[0-9]{1,5}$/.test(String(value)) || Number(value) < 1 || Number(value) > 65535) {
    throw new Error('VOS_PORT_INVALID');
  }
  return Number(value);
}

export function connectionOptions(data) {
  const sshUser = String(data.sshUser ?? '').trim();
  if (sshUser && !/^[a-zA-Z_][a-zA-Z0-9_.-]{0,63}$/.test(sshUser)) throw new Error('Invalid SSH username');
  return { sshUser, sshPort: port(data.sshPort, 22), debugPort: port(data.debugPort, 1182) };
}

const hostname = host => new URL(host.origin).hostname.replace(/^\[|\]$/g, '');

export function checkHttp(host) {
  return new Promise(resolve => {
    const req = request({ hostname: hostname(host), port: port(host.debugPort, 1182),
      path: '/ping', method: 'GET', agent: false, signal: AbortSignal.timeout(4000) }, res => {
      res.destroy();
      resolve(res.statusCode);
    });
    req.on('error', () => resolve(null));
    req.end();
  });
}

export function checkSsh(Client, host, credential, confirm, retain) {
  const { sshUser, sshPort } = connectionOptions(host);
  if (!sshUser) return Promise.reject(new Error('SSH user required'));
  return new Promise((resolve, reject) => {
    const client = new Client();
    let verified = false;
    let finished = false;
    const done = (ok) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      if (ok && verified && retain) {
        retain(client);
        resolve(true);
        return;
      }
      if (ok && verified) resolve(true);
      else reject(new Error('VOS_SSH_FAILED'));
      client.end();
    };
    const timer = setTimeout(() => done(false), 45000);
    client.on('error', () => finished ? client.destroy() : done(false));
    client.once('close', () => { clearTimeout(timer); reject(new Error('VOS_SSH_FAILED')); });
    client.once('ready', () => done(true));
    try {
      client.connect({
        host: hostname(host), port: sshPort, username: sshUser, readyTimeout: 40000,
        ...credential,
        hostVerifier(key, accept) {
          const digest = createHash('sha256').update(key).digest('base64').replace(/=+$/, '');
          Promise.resolve(confirm('SHA256:' + digest)).then(answer => {
            verified = answer === true;
            accept(verified);
          }, () => accept(false));
        },
      });
    } catch { done(false); }
  });
}

export function sshOperation(operation, target, limit) {
  if (operation === 'overview') return 'uptime; df -h /; free -h; systemctl --failed --no-pager --plain; docker ps -a --format "{{.Names}} {{.Status}}"';
  if (typeof target !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_.@-]{0,127}$/.test(target)) return null;
  if (operation === 'service-status') return 'systemctl show -p ActiveState,SubState,Result,MainPID -- ' + target;
  if (operation === 'container-status') return 'docker inspect --format "{{.State.Status}} {{.State.ExitCode}} {{.HostConfig.NanoCpus}} {{.HostConfig.Memory}}" ' + target;
  if (operation === 'restart-service') return 'systemctl restart -- ' + target;
  if (operation === 'restart-container') return 'docker restart ' + target;
  if (operation === 'set-cpus' && typeof limit === 'number' && Number.isFinite(limit) && limit >= 0.1 && limit <= 512) {
    return 'docker update --cpus ' + limit + ' ' + target;
  }
  if (operation === 'set-memory' && Number.isInteger(limit) && limit >= 128 && limit <= 1048576) {
    return 'docker update --memory ' + limit + 'm ' + target;
  }
  return null;
}

export function sshSessions(onChange, lifetime = 900000) {
  const active = new Map();
  function disconnect(id) {
    const entry = active.get(id);
    if (!entry) return;
    active.delete(id);
    clearTimeout(entry.timer);
    entry.client.destroy();
    onChange();
  }
  function connect(id, client) {
    disconnect(id);
    const timer = setTimeout(() => disconnect(id), lifetime);
    timer.unref();
    active.set(id, { client, timer });
    client.once('close', () => {
      if (active.get(id)?.client === client) {
        active.delete(id);
        clearTimeout(timer);
        onChange();
      }
    });
    onChange();
  }
  async function run(host, command, approve) {
    const entry = active.get(host.id);
    if (!entry) return {error:'ssh_disconnected'};
    if (!await approve(host, command)) return {error:'cancelled'};
    if (entry !== active.get(host.id)) return {error:'ssh_disconnected'};
    return new Promise(resolve => {
      let output = '';
      let channel;
      const timer = setTimeout(() => {
        resolve({error:'timeout_check_status'});
        channel?.close();
      }, 30000);
      const finish = result => { clearTimeout(timer); resolve(result); };
      entry.client.exec(command, (error, stream) => {
        if (error) return finish({error:'ssh_exec_failed'});
        channel = stream;
        const read = chunk => { output = (output + chunk.toString()).slice(0, 16384); };
        stream.on('data', read);
        stream.stderr.on('data', read);
        stream.once('error', () => finish({error:'ssh_exec_failed'}));
        stream.once('close', code => finish({exitCode:code ?? null,output}));
        stream.end();
      });
    });
  }
  return { connect, disconnect, run, has: id => active.has(id), close: () => {
    for (const id of active.keys()) disconnect(id);
  }};
}
