// #416: GET /analytics/trends has no `source` field, in the contract or in the live response;
// GET /summary/digest has one and its value is in the contract enum.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import { buildApp, bearer } from '../fixtures/api.mjs';

const requireApi = createRequire(new URL('../../api/package.json', import.meta.url));
const Ajv = requireApi('ajv/dist/2020.js').default;
const ajv = new Ajv({ strict: false, allErrors: true });
requireApi('ajv-formats').default(ajv);
const contract = JSON.parse(readFileSync(new URL('../../contracts/api.yaml', import.meta.url), 'utf8'));
ajv.addSchema(contract, 'contract');
const responseSchema = path => contract.paths[path].get.responses['200'].content['application/json'].schema.$ref;

async function get(t, path) {
  const app = buildApp();
  t.after(() => app.close());
  const response = await app.inject({ url: path, headers: { authorization: bearer('manager-1') } });
  assert.equal(response.statusCode, 200, response.body);
  const body = response.json();
  const validate = ajv.compile({ $ref: `contract${responseSchema(path)}` });
  assert.ok(validate(body), JSON.stringify(validate.errors));
  return body;
}

test('#416 the live /analytics/trends response matches the contract schema and has no source', async t => {
  assert.equal(responseSchema('/analytics/trends'), '#/components/schemas/AnalyticsTrends');
  const schema = contract.components.schemas.AnalyticsTrends;
  assert.equal(schema.additionalProperties, false);
  assert.equal(schema.properties.source, undefined);
  const body = await get(t, '/analytics/trends');
  assert.equal('source' in body, false);
});

test('#416 the live /summary/digest source is one of the contract values', async t => {
  const body = await get(t, '/summary/digest');
  assert.ok(contract.components.schemas.SummaryDigest.properties.source.enum.includes(body.source), body.source);
});
