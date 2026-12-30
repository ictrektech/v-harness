import test from 'node:test';
import assert from 'node:assert/strict';
import { directModels, schedulerModels } from './models.mjs';

test('OpenCode and ViviCode direct model IDs preserve the provider wire name', () => {
  const settings = { baseURL: 'https://example.invalid/v1', apiKey: 'fixture' };
  const models = { alias: { modelID: 'camera' }, text: { capabilities: { input: ['text'] } } };
  assert.deepEqual(directModels({ providers: { example: { settings, models } } }).map(m => m.model), ['camera']);
  const rule = { providerId: 'test', config: { api: { type: 'openai-chat-completions', baseUrl: settings.baseURL },
    access: { apiKey: 'fixture' }, personalModelIds: ['camera'] } };
  assert.equal(directModels({ config: { providerConfigRules: { providerRules: [rule] } } })[0].token, 'fixture');
});

test('scheduler retains host identity and only accepts chat vision models', () => {
  const bridge = { origin: 'http://127.0.0.1:12345', key: 'fixture' };
  const vision = { id: 'vision', name: 'Vision', api: 'openai-chat-completions', vision: true };
  const models = [vision, { ...vision, vision: false }, { ...vision, api: 'openai-responses' }];
  const result = schedulerModels({ data: [{ id: 'a', models }, { id: 'b', models }] }, bridge);
  assert.deepEqual(result.filter(m=>m.api===vision.api).map(m => m.url), ['a','b'].map(id => bridge.origin + '/_vivicode/scheduler/' + id + '/v1'));
  assert.equal(result.filter(m=>m.api==='openai-responses').length,2);
  const url = bridge.origin + '/hosts/a/chat/v1';
  const chamber = { 'vivi-vos-a-chat': { settings: { baseURL: url }, models: {
    alias: { modelID: 'vision', capabilities: { input: ['image'] } } } } };
  assert.equal(schedulerModels(chamber, bridge)[0].url, url);
});

test('honor exact provider image input declarations and disabled models', () => {
  const providerId = 'local';
  const providerRules = [{providerId, config:{api:{type:'openai-chat-completions',baseUrl:'http://localhost/v1'},
    personalModelIds:['text','camera','off']}}];
  const manualProviderModelRules = ['text','camera','off'].map(modelId => ({
    providerId, modelId, config:{enabled:modelId !== 'off',properties:{inputFormat:{supportsImage:modelId !== 'text'}}},
  }));
  const config = {providerConfigRules:{providerRules}, modelConfigRules:{manualProviderModelRules}};
  assert.deepEqual(directModels({config}).map(m=>m.model), ['camera']);
});
