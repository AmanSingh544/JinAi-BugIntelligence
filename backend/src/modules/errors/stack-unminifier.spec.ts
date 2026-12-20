import { mkdtempSync, writeFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { unminifyStack, type SourcemapRecord } from './stack-unminifier';

// esbuild --bundle --minify --sourcemap output for:
//   function computeTotal(cart) { return cart!.items.reduce(...) }   // line 4
//   function onPay() { const total = computeTotal(undefined); ... }  // line 7
// minified: (()=>{function o(e){return e.items.reduce(...)}function r(){let e=o(void 0);...}})();
const SOURCEMAP = {
  version: 3,
  sources: ['checkout.ts'],
  sourcesContent: [
    'interface Cart { items: { price: number }[] }\nexport function computeTotal(cart: Cart | undefined): number {\n  // Bug: cart may be undefined after a failed fetch\n  return cart!.items.reduce((sum, item) => sum + item.price, 0);\n}\nexport function onPay() {\n  const total = computeTotal(undefined);\n  console.log(total);\n}\n(globalThis as any).onPay = onPay;\n',
  ],
  mappings:
    'MACO,SAASA,EAAaC,EAAgC,CAE3D,OAAOA,EAAM,MAAM,OAAO,CAACC,EAAKC,IAASD,EAAMC,EAAK,MAAO,CAAC,CAC9D,CACO,SAASC,GAAQ,CACtB,IAAMC,EAAQL,EAAa,MAAS,EACpC,QAAQ,IAAIK,CAAK,CACnB,CACC,WAAmB,MAAQD',
  names: ['computeTotal', 'cart', 'sum', 'item', 'onPay', 'total'],
};

describe('unminifyStack', () => {
  let dir: string;
  let sourcemaps: Map<string, SourcemapRecord>;

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'unminify-'));
    const path = join(dir, 'app.min.js.map');
    writeFileSync(path, JSON.stringify(SOURCEMAP));
    sourcemaps = new Map([
      [
        'app.min.js',
        { sourcemap_path: path, declared_file: null, sourcemap_parsed: true },
      ],
    ]);
  });

  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('maps frames to original lines and names each frame by its own function', async () => {
    const stack = [
      "TypeError: Cannot read properties of undefined (reading 'items')",
      '    at o (http://localhost:8080/assets/app.min.js:1:30)',
      '    at r (http://localhost:8080/assets/app.min.js:1:82)',
    ].join('\n');

    const out = await unminifyStack(stack, sourcemaps);
    const lines = out!.split('\n');

    // Top frame: inside computeTotal, at `cart!.items`
    expect(lines[0]).toMatch(/^at computeTotal \(checkout\.ts:4:\d+\)$/);
    // Outermost frame has no caller to name it, so it keeps the minified name
    expect(lines[1]).toMatch(/^at r \(checkout\.ts:7:\d+\)$/);
  });

  it('keeps frames without a sourcemap unchanged', async () => {
    const stack = '    at x (http://cdn.example.com/vendor.js:1:5)';
    expect(await unminifyStack(stack, sourcemaps)).toBeNull();
  });
});
