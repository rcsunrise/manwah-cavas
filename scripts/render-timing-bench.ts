// 出图分段耗时实测：在本进程里起一个服务（默认端口 3201，不碰 3100 的开发服务），
// 用同一份提示词和参考图依次请求几个模型，打印网关报的“模型出图 / 收图 / 网关合计”。
// 用法：npx tsx --env-file=.env scripts/render-timing-bench.ts <调试转储目录> [模型,模型...] [分辨率]
// 调试转储目录取 .data/debug/gateway/ 下的一个（prompt.txt + ref*.webp/jpeg）。
// 以 system 身份调用，不记用户扣点，但上游照常计费。
import fs from 'node:fs';
import path from 'node:path';

const PORT = process.env.BENCH_PORT || '3201';
process.env.PORT = PORT;

const [dumpDir, modelsArg, resArg] = process.argv.slice(2);
if (!dumpDir) {
  console.error('用法：npx tsx --env-file=.env scripts/render-timing-bench.ts <调试转储目录> [模型,...] [分辨率]');
  process.exit(1);
}
const models = (modelsArg || 'gemini-nano-banana-3-c,gemini-3-pro-image-preview,gpt-image-2.6-flare-c,gemini-3.1-flash-image-preview')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const resolution = resArg || '2K';

const promptRaw = fs.readFileSync(path.join(dumpDir, 'prompt.txt'), 'utf-8');
const aspectRatio = /aspectRatio=([\d:]+)/.exec(promptRaw)?.[1] || '4:3';
const prompt = promptRaw.split(/\r?\n\r?\n/).slice(1).join('\n\n').trim() || promptRaw;
const images = fs
  .readdirSync(dumpDir)
  .filter((f) => /^ref\d+_/.test(f))
  .sort()
  .map((f) => {
    const ext = path.extname(f).slice(1).replace('jpg', 'jpeg');
    const role = /^ref\d+_(.+)\.\w+$/.exec(f)?.[1] || 'style_reference';
    return { data: `data:image/${ext};base64,${fs.readFileSync(path.join(dumpDir, f)).toString('base64')}`, mimeType: `image/${ext}`, role };
  });

const sec = (ms?: number) => (typeof ms === 'number' ? `${(ms / 1000).toFixed(1)}s` : '?');

async function main() {
  await import('../server');
  const { internalGatewayHeaders } = await import('../server/middleware/apiGuard');
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/api/health`);
      if (r.ok) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 1000));
  }
  console.log(`\n=== 出图实测：${models.length} 个模型 · ${resolution} · ${aspectRatio} · 参考图 ${images.length} 张 · 提示词 ${prompt.length} 字 ===`);
  const rows: string[] = [];
  for (const model of models) {
    const started = Date.now();
    let line: string;
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/api/gateway/generate-image`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...internalGatewayHeaders('system') },
        body: JSON.stringify({ prompt, model, aspectRatio, resolution, images, generationIntent: 'image_edit' }),
        signal: AbortSignal.timeout(600_000)
      });
      const text = await res.text();
      const total = Date.now() - started;
      let json: any = null;
      try {
        json = JSON.parse(text);
      } catch {}
      const t = json?.timing || {};
      const ok = Boolean(json?.imageUrl || json?.images?.length || json?.data?.length);
      const imgChars = typeof json?.imageUrl === 'string' ? json.imageUrl.length : 0;
      line = ok
        ? `${model.padEnd(32)} 合计 ${sec(total)} | 模型出图 ${sec(t.upstreamHeadersMs)} | 收图 ${sec(t.upstreamBodyMs)}（${((t.upstreamChars || 0) / 1e6).toFixed(1)}M 字符）| 上游合计 ${sec(t.upstreamTotalMs)} | 网关合计 ${sec(t.gatewayTotalMs)} | 返回图 ${(imgChars / 1e6).toFixed(1)}M 字符`
        : `${model.padEnd(32)} 失败 ${sec(total)}：${String(json?.error?.message || json?.error || text).slice(0, 160)}`;
    } catch (e: any) {
      line = `${model.padEnd(32)} 异常 ${sec(Date.now() - started)}：${e?.message || e}`;
    }
    console.log(line);
    rows.push(line);
  }
  console.log('\n=== 汇总 ===\n' + rows.join('\n'));
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
