import { describe, it, expect } from 'vitest';
import request from 'supertest';
import type { Router } from 'express';
import app from '../src/app';
import routes from '../src/routes';
import { openApiSpec } from '../src/docs/openapi';

type Layer = {
  route?: { path: string; methods: Record<string, boolean> };
  regexp?: RegExp;
  handle?: Router & { stack?: Layer[] };
};

// The mount path of a sub-router in src/routes/index.ts, from Express 4's layer regexp
// (for example ^\/auth\/?(?=\/|$) for router.use('/auth', ...))
// This reads Express 4 internals: update it when the API moves to Express 5.
function mountPath(layer: Layer): string {
  const match = layer.regexp?.source.match(/^\^\\\/([\w-]+)\\\/\?\(\?=\\\/\|\$\)$/);
  if (!match) throw new Error(`Can't read the mount path of ${layer.regexp}`);
  return `/${match[1]}`;
}

// Every route the API serves under /api, as "METHOD /path/{param}"
function expressRoutes(): string[] {
  const found: string[] = [];
  for (const mount of (routes as unknown as { stack: Layer[] }).stack) {
    const prefix = mountPath(mount);
    for (const layer of mount.handle?.stack ?? []) {
      if (!layer.route) continue; // router.use() middleware, not a route
      const path = (prefix + (layer.route.path === '/' ? '' : layer.route.path)).replace(/:(\w+)/g, '{$1}');
      for (const method of Object.keys(layer.route.methods)) found.push(`${method.toUpperCase()} ${path}`);
    }
  }
  return found.sort();
}

const METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const;
type Operation = { parameters?: Array<{ name: string; in: string }> };

function documentedRoutes(): string[] {
  const found: string[] = [];
  for (const [path, item] of Object.entries(openApiSpec.paths)) {
    for (const method of METHODS) {
      if (method in item) found.push(`${method.toUpperCase()} ${path}`);
    }
  }
  return found.sort();
}

describe('API documentation', () => {
  it('documents every route the API serves, and nothing else', () => {
    const served = expressRoutes();
    expect(served.length).toBeGreaterThan(30);
    expect(documentedRoutes()).toEqual(served);
  });

  it('describes every path parameter', () => {
    for (const [path, item] of Object.entries(openApiSpec.paths)) {
      const names = [...path.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
      for (const method of METHODS) {
        const operation = (item as Record<string, Operation>)[method];
        if (!operation) continue;
        const described = (operation.parameters ?? []).filter((p) => p.in === 'path').map((p) => p.name);
        expect(described.sort(), `${method.toUpperCase()} ${path}`).toEqual([...names].sort());
      }
    }
  });

  it('resolves every schema reference', () => {
    const schemas = Object.keys(openApiSpec.components.schemas);
    const refs = [...JSON.stringify(openApiSpec).matchAll(/"#\/components\/schemas\/(\w+)"/g)].map((m) => m[1]);
    expect(refs.length).toBeGreaterThan(0);
    for (const name of refs) expect(schemas).toContain(name);
  });

  it('serves the OpenAPI description at /api/openapi.json', async () => {
    const res = await request(app).get('/api/openapi.json');
    expect(res.status).toBe(200);
    expect(res.body.openapi).toBe('3.0.3');
    expect(res.body.servers).toEqual([{ url: '/api', description: 'This API' }]);
  });

  it('serves Swagger UI at /api/docs', async () => {
    const res = await request(app).get('/api/docs/');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/html/);
    expect(res.text).toContain('swagger-ui');
  });
});
