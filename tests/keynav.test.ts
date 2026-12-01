import { describe, expect, it } from 'vitest';
import { stepCalc, stepCategory } from '@/app/keynav';
import { CATEGORIES } from '@/app/registry';

const ready = (catId: string) => CATEGORIES.find((c) => c.id === catId)!.calcs.filter((c) => c.load && !c.aliasOf).map((c) => c.id);
const cats = CATEGORIES.filter((c) => c.calcs.some((x) => x.load && !x.aliasOf)).map((c) => c.id);
const last = <T>(a: T[]): T => a[a.length - 1];
const all = cats.flatMap(ready);

describe('Ctrl+arrow stepping through the calculators', () => {
  it('Ctrl+→ visits every ready calculator once, in menu order, and wraps around', () => {
    const seen: string[] = [];
    let id = all[0];
    do {
      seen.push(id);
      id = stepCalc(id, 1);
    } while (id !== all[0] && seen.length <= all.length);
    expect(seen).toEqual(all);
  });

  it('Ctrl+← is the reverse, and runs back into the previous category', () => {
    for (let i = 0; i < all.length; i++) expect(stepCalc(stepCalc(all[i], 1), -1)).toBe(all[i]);
    const second = ready(cats[1]);
    expect(stepCalc(second[0], -1)).toBe(last(ready(cats[0])));
    expect(stepCalc(all[0], -1)).toBe(last(all));
  });

  it('skips links (↗) and steps from another version or a planned page', () => {
    const links = CATEGORIES.flatMap((c) => c.calcs.filter((x) => x.aliasOf).map((x) => x.id));
    for (const id of all) expect(links).not.toContain(stepCalc(id, 1));
    expect(stepCalc(`${all[3]}@old`, 1)).toBe(all[4]);
    // A planned page (or, once every page is built, an unknown one) steps by its category.
    const cat = CATEGORIES.find((c) => c.calcs.some((x) => !x.load) && ready(c.id).length) ?? CATEGORIES.find((c) => ready(c.id).length)!;
    const planned = cat.calcs.find((x) => !x.load)?.id ?? `${cat.id}/not-yet-built`;
    const i = cats.indexOf(cat.id);
    expect(stepCalc(planned, -1)).toBe(last(ready(cat.id)));
    expect(stepCalc(planned, 1)).toBe(ready(cats[(i + 1) % cats.length])[0]);
  });

  it('Ctrl+↓ / Ctrl+↑ go to the first calculator of the next / previous category', () => {
    const mid = last(ready(cats[1]))!;
    expect(stepCategory(mid, 1)).toBe(ready(cats[2])[0]);
    expect(stepCategory(mid, -1)).toBe(ready(cats[0])[0]);
    expect(stepCategory(ready(last(cats))[0], 1)).toBe(ready(cats[0])[0]);
    expect(stepCategory(ready(cats[0])[0], -1)).toBe(ready(last(cats))[0]);
  });
});
