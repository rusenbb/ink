// The object library: reusable drawn things for the series, by category.
// Each file registers its objects; `objects` lists them all, `object(key, at)` makes one.
export * from "./kit.ts";
export * from "./mind.ts";
export * from "./choice.ts";
export * from "./chance.ts";
export * from "./search.ts";
export * from "./learning.ts";
export * from "./language.ts";
export * from "./machine.ts";
export * from "./world.ts";
export * from "./engraved.ts";

// Every object is also a CLI maker: bin/ink do s.json '{"op":"draw","id":"s","make":"balance-scale","args":{"size":300},"at":[960,540]}'
import { makers } from "../session.ts";
import { objects, object } from "./kit.ts";
import { v } from "../geom.ts";
import { palette } from "../style.ts";
const col = (c?: string) => (c && c in palette ? (palette as Record<string, string>)[c] : c);
for (const key of Object.keys(objects)) makers[key] ??= (a) => object(key, v(0, 0), { ...a, color: col(a.color), accent: col(a.accent) });
