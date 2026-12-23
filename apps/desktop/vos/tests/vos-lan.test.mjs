import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDevice, relocation, sameSubnet } from '../vivi-vos-lan.mjs';

const host = {origin:'https://192.168.1.2:1180', pin:'trusted', password:'encrypted', lanDevice:'vos-a'};
const device = {device:'vos-a', address:'192.168.1.3'};
test('discovery only accepts private VOS sources and ignores embedded URLs', () => {
  const packet = Buffer.from(JSON.stringify({alias:'vos-a', fingerprint:'ephemeral', deviceModel:'headless', url:'https://example.org'}));
  assert.deepEqual(parseDevice(packet,device.address), device);
  assert.equal(parseDevice(packet,'8.8.8.8'), undefined);
  assert.equal(parseDevice(Buffer.from('{'), device.address), undefined);
  assert.equal(parseDevice(Buffer.alloc(4097), device.address), undefined);
});
test('movement requires the saved certificate, preserves the port and rejects ambiguity', async () => {
  const verify = async (url, pin) => url.hostname === device.address && pin === host.pin;
  const other = {...device,address:'192.168.1.4'};
  assert.deepEqual(await relocation(host,[other,device],verify), {origin:'https://192.168.1.3:1180',lanDevice:'vos-a'});
  assert.deepEqual(await relocation(host,[other],verify), {conflict:true});
  assert.equal(await relocation(host,[other,device],async () => true), undefined);
  assert.equal(await relocation({...host,pin:''},[device],verify), undefined);
  assert.equal(await relocation({...host,lanDevice:undefined},[device],verify), undefined);
  assert.equal(await relocation(host,[{...device,device:'vos-b'}],verify), undefined);
});

test('ignore broadcasts from unrelated bridge networks', () => {
  const lan = {address:'192.168.1.9', netmask:'255.255.255.0'};
  assert.equal(sameSubnet(lan, '192.168.1.42'), true);
  assert.equal(sameSubnet(lan, '172.17.0.1'), false);
  assert.equal(sameSubnet(lan, '169.254.2.3'), false);
});
