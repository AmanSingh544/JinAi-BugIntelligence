// Rasterises the jinAi app icon (public/icons/icon.svg, from the jinAi design
// system's `jinai-c-icon.svg`) into the PNG sizes the manifest needs.
// Usage: node gen-icons.js   (needs the `canvas` package)
const { createCanvas, loadImage } = require('canvas');
const fs = require('fs');
const path = require('path');

const sizes = [16, 48, 128];
const outDir = path.join(__dirname, 'public', 'icons');
const src = path.join(outDir, 'icon.svg');

(async () => {
  const img = await loadImage(fs.readFileSync(src));
  for (const size of sizes) {
    const canvas = createCanvas(size, size);
    canvas.getContext('2d').drawImage(img, 0, 0, size, size);
    fs.writeFileSync(path.join(outDir, `icon${size}.png`), canvas.toBuffer('image/png'));
    console.log(`Created icon${size}.png`);
  }
})();
