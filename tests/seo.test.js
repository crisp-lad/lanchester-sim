import { existsSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const SITE = 'https://crisp-lad.github.io/lanchester-sim/';
const html = readFileSync('index.html', 'utf8');
const attr = (tag, name) => html.match(new RegExp(`<${tag}[^>]* ${name}="([^"]*)"`))?.[1];
const title = html.match(/<title>(.*?)<\/title>/)[1];

it('has a title and description that fit in search results', () => {
  expect(title.length).toBeLessThanOrEqual(60);
  const description = attr('meta name="description"', 'content');
  expect(description.length).toBeGreaterThan(70);
  expect(description.length).toBeLessThanOrEqual(170);
  expect(attr('meta property="og:description"', 'content')).toBe(description);
  expect(attr('meta property="og:title"', 'content')).toBe(title);
});

it('uses the live address everywhere', () => {
  expect(attr('link rel="canonical"', 'href')).toBe(SITE);
  expect(attr('meta property="og:url"', 'content')).toBe(SITE);
  expect(readFileSync('public/sitemap.xml', 'utf8')).toContain(`<loc>${SITE}</loc>`);
  const data = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  expect(data).toMatchObject({ '@type': 'WebApplication', name: title, url: SITE });
});

it('has a preview image of the size it declares', () => {
  const file = attr('meta property="og:image"', 'content').replace(SITE, 'public/');
  expect(existsSync(file)).toBe(true);
  const png = readFileSync(file);
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
  expect(png.length).toBeLessThan(1_000_000);
});

it('has one main heading and does not block search engines', () => {
  expect(html.match(/<h1/g)).toHaveLength(1);
  expect(html).not.toMatch(/noindex/);
});

it('keeps the Google Search Console tag, which must stay for the site to remain verified', () => {
  expect(attr('meta name="google-site-verification"', 'content')).toBe('PqI7L_cakt-nY7HU9QDBr4QmRBYiuXBUquZlcgDSUwo');
});
