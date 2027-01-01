// Run with the regular Vite server active (npm run dev).
import sharp from 'sharp';
import { openBrowser } from '../qa/browser.mjs';
const browser = await openBrowser();
try {
  const page = await browser.newPage();
  const url = process.env.DEV_URL || 'http://localhost:5173/';
  await page.route(url, (route) => route.fulfill({ contentType: 'text/html', body: '<title>Tree bake</title>' }));
  await page.goto(url);
  const layers = await page.evaluate(async () => {
    const { renderTrees } = await import('/tools/release/treeStudio.js');
    return await renderTrees();
  });
  for (const [key, views] of Object.entries(layers)) {
    const w = key === 'pine' ? 288 : 384;
    const images = await Promise.all(
      views.map((s) => sharp(Buffer.from(s, 'base64')).resize(w, 384, { fit: 'fill' }).png().toBuffer())
    );
    await sharp({ create: { width: w * 2, height: 384, channels: 4, background: '#00000000' } })
      .composite(images.map((input, i) => ({ input, top: 0, left: w * i })))
      .webp({ lossless: true })
      .toFile('public/pbr/' + key + '-far.webp');
    console.log('Baked', key);
  }
} finally {
  await browser.close();
}
