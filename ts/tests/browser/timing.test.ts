import { it } from "bun:test";
import { Driver, engine } from "./driver";
const page = new Driver();
const para = (n: number) =>
  `Paragraph ${n} has a sentence of ordinary length in it, as most of them do.`;
function doc(blocks: number) {
  if (blocks <= 1000) return Array.from({ length: blocks }, (_, i) => para(i));
  const out: unknown[] = ["Typed here"];
  let left = blocks - 1;
  while (left > 0) {
    const n = Math.min(left - 1, 1000);
    out.push({ type: "quote@1", body: Array.from({ length: n }, (_, i) => para(i)) });
    left -= n + 1;
  }
  return out;
}
for (const n of [300, 1000, 20000])
  it(`${n}`, async () => {
    const t = Date.now();
    await page.open(doc(n));
    const opened = Date.now() - t;
    const checks = await page.run(() => {
      const e = window.proof.editor!;
      const c: number[] = [];
      for (let i = 0; i < 5; i++) {
        const a = performance.now();
        e.check();
        c.push(performance.now() - a);
      }
      const a = performance.now();
      e.content();
      return [c.sort((x, y) => x - y)[2]!, performance.now() - a];
    });
    await page.run(() => {
      const p = document.querySelector<HTMLElement>(".ProseMirror")!;
      p.focus();
      getSelection()!.collapse(p.firstChild!.firstChild!, 3);
    });
    await page.settle();
    await page.run(() => {
      const w = window as any;
      w.k = [];
      w.frames = [];
      let last = performance.now();
      const f = () => {
        const now = performance.now();
        w.frames.push(now - last);
        last = now;
        w.raf = requestAnimationFrame(f);
      };
      f();
      document.addEventListener(
        "keydown",
        (e) => {
          const a = e.timeStamp;
          const s = performance.now();
          requestAnimationFrame(() => {
            w.k.push([performance.now() - s, s - a]);
          });
        },
        true
      );
    });
    const end = Date.now() + 5000;
    let i = 0;
    while (Date.now() < end && i < 30) {
      await page.hands.press("x");
      i++;
      await Bun.sleep(i % 5 === 0 ? 320 : 60);
    }
    const r = await page.run(() => {
      const w = window as any;
      cancelAnimationFrame(w.raf);
      return { k: w.k, frames: w.frames };
    });
    await page.run(() => {
      const w = window as any;
      w.e = [];
      document.addEventListener(
        "keydown",
        () => {
          const s = performance.now();
          requestAnimationFrame(() => setTimeout(() => w.e.push(performance.now() - s)));
        },
        { capture: true }
      );
    });
    await page.frame("Paragraph, 1 of");
    if (n > 1000) {
      await page.press("ArrowDown", "ArrowRight");
    }
    await page.press("Enter");
    await page.run(() => {
      (window as any).e = [];
    });
    for (let j = 0; j < 7; j++) await page.press("Enter");
    const es = (await page.run(() => (window as any).e)).sort((a: number, b: number) => a - b);
    const ks = r.k.map((x: number[]) => x[0]!).sort((a: number, b: number) => a - b);
    const fs = r.frames.sort((a: number, b: number) => b - a);
    console.log(
      "TIME",
      engine,
      n,
      `open ${opened} check ${checks[0]!.toFixed(1)} tidy ${checks[1]!.toFixed(1)} key med ${ks[ks.length >> 1]?.toFixed(1)} max ${ks.at(-1)?.toFixed(1)} n${ks.length} delay ${Math.max(...r.k.map((x: number[]) => x[1])).toFixed(0)} enter med ${es[3]?.toFixed(0)} worst frames ${fs.slice(0, 4).map((x: number) => x.toFixed(0))}`
    );
  }, 60000);
