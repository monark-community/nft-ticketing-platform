import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { trustProxySetting } from '../src/lib/trustProxy';

describe('trustProxySetting (#447)', () => {
  it('trusts no proxy when unset, empty or false', () => {
    expect(trustProxySetting(undefined)).toBe(false);
    expect(trustProxySetting('')).toBe(false);
    expect(trustProxySetting('  ')).toBe(false);
    expect(trustProxySetting('false')).toBe(false);
    expect(trustProxySetting('FALSE')).toBe(false);
  });

  it('reads the number of proxy hops', () => {
    expect(trustProxySetting('0')).toBe(0);
    expect(trustProxySetting('2')).toBe(2);
    expect(trustProxySetting(' 2 ')).toBe(2);
  });

  it('passes Express subnet settings through', () => {
    expect(trustProxySetting('loopback')).toBe('loopback');
    expect(trustProxySetting('loopback, linklocal')).toBe('loopback, linklocal');
  });

  it('only trusts every proxy when explicitly asked', () => {
    expect(trustProxySetting('true')).toBe(true);
  });
});

describe("req.ip behind Vercel and Render (#447)", () => {
  it("shows the visitor's address with two trusted hops", async () => {
    const app = express();
    app.set('trust proxy', trustProxySetting('2'));
    app.get('/', (req, res) => {
      res.json({ ip: req.ip });
    });

    // The socket is the closest proxy (Render), then Vercel's address, then the visitor
    const res = await request(app).get('/').set('X-Forwarded-For', '203.0.113.7, 10.0.0.1');

    expect(res.status).toBe(200);
    expect(res.body.ip).toBe('203.0.113.7');
  });

  it('ignores X-Forwarded-For when no proxy is trusted', async () => {
    const app = express();
    app.set('trust proxy', trustProxySetting(undefined));
    app.get('/', (req, res) => {
      res.json({ ip: req.ip });
    });

    const res = await request(app).get('/').set('X-Forwarded-For', '203.0.113.7');

    expect(res.body.ip).not.toBe('203.0.113.7');
    expect(['127.0.0.1', '::1', '::ffff:127.0.0.1']).toContain(res.body.ip);
  });
});
