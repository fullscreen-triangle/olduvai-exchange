/**
 * The sandbox's executor, with every grammar this application ships registered on it.
 *
 * ⭐ **This is the one place a grammar is added.** `notes/40-framework-implementation.md` §3.2
 * plans two — CyneScript, and dendra, whose lexer comes from a different donor (buhera-west's
 * `web/src/dendra`) and is now ported to `./dendra/`. Adding it was one import and one
 * `.register(dendra)` below; neither `executor.js` nor `components/Sandbox.js` changed, because
 * the page lists whatever `executor.list()` returns.
 *
 * ⚠️ A fresh executor per call, not a module-level singleton. An executor holds only its
 * grammar table, so sharing one would be harmless today — and would stop being harmless the
 * first time a test registers a stub grammar and every later test inherits it.
 */

import { Executor } from "./executor.js";
import { cynes } from "./cynes/index.js";
import { dendra } from "./dendra/index.js";

export function sandboxExecutor() {
  return new Executor().register(cynes).register(dendra);
}
